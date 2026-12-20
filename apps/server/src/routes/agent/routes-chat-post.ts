import { requireHarnessConnection } from '@/lib/agent/providers'
import { startTraceSpan } from '@/lib/agent/tracing'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { signNgertiinToken } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { requestClient } from '@/lib/request-origin'
import { launchAcceptedChatTurn, persistAppTurn } from './chat-post-run'
import { awaitAdoptedPreviewRun, resolvePreviewWaitFromChat } from './chat-preview-resume'
import { handleExistingRun, resumeFromRedisOrThrow } from './chat-resume'
import { buildSlackBoundTurnPlan } from './chat-slack-bound'
import { agent } from './router'
import { claimAgentRunForSession, createAgentRun } from './run-registry'
import { streamAgentRunResponse } from './run-stream'
import { admitRuntimeChat } from './runtime-chat-admission'
import { isQueued, queuedReply, queueForWaitingRuntime } from './session-queue-share-approval'
import { queueForSignIn } from './session-queue-sign-in'
import { admitQueueableChat, queuedChatReply } from './session-queue-turn'
import { getFirstUserMessage } from './transcript'
import { acceptAgentRun } from './turn-start-frame'
import type { AgentChatBody, AgentRunTrace, InternalChatCtx } from './types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { Context } from 'hono'
import type { AuthVariables } from '@/middleware/auth'

import { prepareChatAdmission } from './chat-admission'
import { resolveAdmissionSnapshot } from './chat-admission-snapshot'

agent.post('/chat', (c) => postAgentChat(c))

/** Account-owned launches reuse chat admission and lifecycle, including the durable first-send receipt. */
export async function postAgentChat(
  c: Context<{ Variables: AuthVariables }>,
  prepared?: AgentChatBody,
) {
  const admission = await prepareChatAdmission(c, prepared)

  if (admission instanceof Response) return admission
  const {
    userId,
    requestId,
    locale,
    body,
    id,
    teamId,
    streamId,
    localToolsEnabled,
    conversationForResume,
    runOwnerUserId,
    requestedRuntimeId,
    boundProviderConnectionId,
    launch,
    readOnlyResume,
    slackThread,
    clientView,
    kubeContext,
    requestedCredentialAccess,
    resumeParams,
  } = admission

  let handedOff = false

  try {
    // Someone was asked to sign this agent in: the send waits for them.
    const chatRuntime =
      (await queueForSignIn(resumeParams)) ??
      (await resolveConversationChatRuntime(teamId, conversationForResume, {
        userId,
        sessionId: id,
        providerConnectionId: boundProviderConnectionId,
        ...(!readOnlyResume && {
          execution: {
            previous: conversationForResume,
            newWorkspace: admission.newWorkspace,
            model: body.initialSessionConfig?.model,
          },
        }),
        ...(body.agentRuntime ? { runtime: body.agentRuntime } : {}),
        ...(requestedRuntimeId ? { runtimeId: requestedRuntimeId } : {}),
      }).catch((error: unknown) => queueForWaitingRuntime(error, resumeParams)))

    if (isQueued(chatRuntime)) {
      handedOff = true
      await launch?.acknowledge('queued')

      return queuedChatReply(body, queuedReply(streamId, chatRuntime))
    }
    requireHarnessConnection(chatRuntime.runtime, boundProviderConnectionId)
    const runtimeProvider = chatRuntime.runtime
    const runtimeModelId = chatRuntime.runtime
    let releaseAgentRunClaim: (() => void) | null = null
    let queuedItem: PendingUserMessage | undefined

    const runtimeSnapshot = await resolveAdmissionSnapshot(c, admission)
    const runtimeOwnsAdmission = runtimeSnapshot?.schemaVersion === 2

    if (!readOnlyResume) {
      // A runtime that does not answer cannot say what it waits for: a new message queues for it.
      // The queue holds on the same state (queued-turn.ts `ready`); keep the two in step.
      const previewWait =
        runtimeSnapshot?.state === 'disconnected' && !body.resumeReason
          ? null
          : await resolvePreviewWaitFromChat({
              userId,
              sessionId: id,
              streamId,
              body,
              snapshot: runtimeSnapshot,
            })

      if (previewWait) {
        const adopted = await awaitAdoptedPreviewRun(runOwnerUserId, streamId)
        const attached = adopted ? handleExistingRun(adopted, resumeParams) : null

        return await (attached ?? resumeFromRedisOrThrow(resumeParams))
      }
      const queue = await admitQueueableChat({ ...resumeParams, snapshot: runtimeSnapshot })

      if (queue?.mode === 'queued') {
        handedOff = true
        await launch?.acknowledge('queued')

        return queuedChatReply(body, { status: 'queued', streamId })
      }
      if (queue) [releaseAgentRunClaim, queuedItem] = [queue.release, queue.item]
      else {
        // A continuation or a reply belongs to a turn already running: the runtime admits it.
        await admitRuntimeChat(runtimeSnapshot, {
          attached: conversationForResume?.claudeCodePreview ? conversationForResume : undefined,
          replying: Boolean(body.resumeReason),
          read: conversationExecutionState,
        })
        if (!runtimeOwnsAdmission)
          releaseAgentRunClaim = await claimAgentRunForSession(runOwnerUserId, id)
      }
    }

    try {
      const slackPlan =
        slackThread || conversationForResume
          ? await buildSlackBoundTurnPlan({
              body,
              clientView,
              sessionId: id,
              runOwnerUserId,
              teamId,
              serverHistoryOnly: !body.continueAfterInterruption || runOwnerUserId !== userId,
            })
          : null
      const messages = slackPlan?.messages ?? clientView
      const firstMessage = getFirstUserMessage(messages)
      const isPotentialNewConversation = messages.length === 1 && messages[0]?.role === 'user'
      const turn = {
        body,
        teamId,
        messages,
        firstMessage,
        locale,
        credentialAccess: requestedCredentialAccess?.access,
        chatRuntime,
      }

      // A conversation the server does not have yet is stored before the run is
      // accepted: the app takes the run's first frame to mean the chat exists, and
      // reads it (participants, model config) from then on. A failure here is the
      // request's own error, before any run or frame exists.
      if (!conversationForResume && !teamId) {
        throw new AppError(
          400,
          'invalid_request',
          'An agent conversation is missing its Team scope.',
        )
      }
      const storedTurn = conversationForResume
        ? undefined
        : await persistAppTurn(runOwnerUserId, turn).catch((err: unknown) => {
            logEvent('error', 'agent.chat.accepted_turn_persist.error', {
              request_id: requestId,
              session_id: id,
              team_id: teamId,
              credential_access_requested: requestedCredentialAccess !== null,
              error_message: err instanceof Error ? err.message : String(err),
            })
            throw err
          })

      const chatSpan = startTraceSpan({
        name: 'turn',
        type: 'task',
        metadata: {
          route: '/agent/chat',
          method: 'POST',
          requestId,
          userId,
          sessionId: id,
          teamId,
          streamId,
          locale,
          provider: runtimeProvider,
          modelId: runtimeModelId,
          isNewConversation: isPotentialNewConversation,
          messageCount: messages.length,
        },
      })

      const header = (name: string) => c.req.header(name)
      const chatCtx: InternalChatCtx = {
        requestId,
        streamId,
        userId,
        // Never this sign-in: the runtime gets its own token; a CLI token passes as is (team limit).
        ngertiinToken: c.get('cliToken')
          ? c.get('authToken')
          : signNgertiinToken(userId, 8 * 60 * 60),
        locale,
        currentUrl: header('X-Atlas-Url') ?? header('referer') ?? header('origin') ?? null,
        localToolsEnabled,
        secretCardEnabled: body.clientCapabilities?.secretCard === true,
        kubeContext,
        diagramId: c.req.header('X-Atlas-Diagram-Id')?.trim() || undefined,
        isInApp: true,
        agentOrigin: 'user',
        client: requestClient(header),
      }

      logEvent('info', 'agent.chat.start', {
        request_id: requestId,
        user_id: userId,
        session_id: id,
        team_id: teamId,
        stream_id: streamId,
        provider: runtimeProvider,
        model_id: runtimeModelId,
        locale,
        message_count: messages.length,
        is_new_conversation: isPotentialNewConversation,
        resume: Boolean(body.resume),
        continue_after_interruption: Boolean(body.continueAfterInterruption),
        local_tools_enabled: localToolsEnabled,
        client_version: c.req.header('X-Atlas-Client') ?? undefined,
      })

      const runTrace: AgentRunTrace = {
        requestId,
        userId,
        sessionId: id,
        teamId,
        streamId,
        route: '/agent/chat',
        method: 'POST',
        chatSpan,
      }
      const run = createAgentRun(runOwnerUserId, id, streamId, runTrace)

      acceptAgentRun(run, messages)
      launchAcceptedChatTurn({
        ...turn,
        run,
        chatCtx,
        chatSpan,
        credentialAccessRequested: requestedCredentialAccess !== null,
        releaseClaim: releaseAgentRunClaim,
        queued: queuedItem,
        direct: true,
        storedTurn,
        ...(boundProviderConnectionId ? { providerConnectionId: boundProviderConnectionId } : {}),
      })

      handedOff = true
      if (launch)
        await launch.acknowledge('started').catch(() =>
          logEvent('warn', 'agent.code.launch_receipt_failed', {
            session_id: id,
            stream_id: streamId,
          }),
        )
      if (prepared) return c.json({ status: 'started', sessionId: id }, 202)

      return streamAgentRunResponse(run, body.resumeFrom)
    } catch (err) {
      releaseAgentRunClaim?.()
      throw err
    }
  } finally {
    if (launch && !handedOff) await launch.refused()
  }
}
