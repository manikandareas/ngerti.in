import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db'
import { boundProviderConnectionId as boundProviderConnectionIdOf } from '@/lib/agent/db/credential-source'
import {
  beginProjectPreparation,
  projectPreparationIsPending,
} from '@/lib/agent/projects/preparation'
import {
  assertHarnessCanUseConnection,
  providerAccessRevoked,
  requireBoundProviderAccess,
  requireProviderAccess,
} from '@/lib/agent/providers'
import { startTraceSpan } from '@/lib/agent/tracing'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { signNgertiinToken } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { requestClient } from '@/lib/request-origin'

import { resolveChatConversation } from './chat-conversation'
import { isFirstTurn, shouldInitializePermissionMode } from './chat-permission-mode'
import { launchAcceptedChatTurn, persistAppTurn } from './chat-post-run'
import { awaitAdoptedPreviewRun, resolvePreviewWaitFromChat } from './chat-preview-resume'
import { handleExistingRun, resumeFromRedisOrThrow } from './chat-resume'
import { buildSlackBoundTurnPlan, findSlackBoundThread } from './chat-slack-bound'
import { acceptClientTail, validateChatBody } from './chat-validate'
import { resolveAgentCredentialAccess } from './credential-resolve'
import { agent } from './router'
import { agentRunKey, agentRuns, claimAgentRunForSession, createAgentRun } from './run-registry'
import { streamAgentRunResponse } from './run-stream'
import { admitRuntimeChat } from './runtime-chat-admission'
import { isQueued, queuedReply, queueForWaitingRuntime } from './session-queue-share-approval'
import { queueForSignIn } from './session-queue-sign-in'
import { admitQueueableChat, queuedChatContext, queuedChatReply } from './session-queue-turn'
import { readTeamIdCandidate, resolveVerifiedTeamId, sanitizeKubeContextHeader } from './team-scope'
import { getFirstUserMessage, persistAcceptedConversationTurn } from './transcript'
import { acceptAgentRun } from './turn-start-frame'

import type { AgentChatBody, AgentRunTrace, InternalChatCtx } from './types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

agent.post('/chat', async (c) => {
  const userId = c.get('userId')
  const requestId = c.get('requestId') ?? randomUUID()
  const locale = c.req.header('X-Atlas-Locale') ?? 'en-US'
  const body = await c.req.json<AgentChatBody>().catch(() => {
    throw new AppError(400, 'invalid_request', 'The request body is not valid JSON')
  })
  const { id } = body
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))

  validateChatBody(body)
  const streamId = body.streamId?.trim() || randomUUID()
  const localToolsEnabled = body.clientCapabilities?.localTools === true
  let conversationForResume = await resolveChatConversation(body, userId, teamId)

  if (conversationForResume?.projectFork?.state === 'copying')
    throw new AppError(409, 'project_fork_preparing', 'Wait for the fork history to be copied.')
  const runOwnerUserId = conversationForResume?.userId ?? userId

  if (runOwnerUserId === userId && shouldInitializePermissionMode(body, conversationForResume)) {
    await initializeSessionBypass(id, userId, body.permissionMode === 'bypass')
  }
  const readOnlyResume = body.resume === true && runOwnerUserId !== userId
  // Resolve Slack binding alongside attribution.
  const clientViewPromise = acceptClientTail(
    body,
    id,
    runOwnerUserId,
    conversationForResume,
    userId,
    c.req.header('X-Ngertiin-Device-Id')?.trim() || undefined,
    c.get('cliToken'),
    teamId,
  )
  const slackThread =
    !body.resume && conversationForResume
      ? await findSlackBoundThread(id, conversationForResume.metadata?.source)
      : null
  const clientView = await clientViewPromise

  if ((body.workspace?.projectId || body.workspace?.scratch) && !body.resume) {
    if (
      !teamId ||
      !body.runtimeId ||
      runOwnerUserId !== userId ||
      (!isFirstTurn(body, conversationForResume) &&
        !(body.workspace.projectId
          ? conversationForResume?.workspace?.projectId === body.workspace.projectId
          : conversationForResume?.workspace?.scratchId))
    )
      throw new AppError(
        409,
        'project_binding_conflict',
        'Choose a project and agent before starting a task.',
      )
    const { bindProjectTask, bindScratchTask } = await import('@/lib/agent/projects/task-binding')
    const binding = {
      scope: { teamId, ownerId: userId },
      sessionId: id,
      runtimeId: body.runtimeId,
      firstMessage: getFirstUserMessage(clientView),
      locale,
      existing: conversationForResume,
    }

    conversationForResume = body.workspace.projectId
      ? await bindProjectTask({
          ...binding,
          projectId: body.workspace.projectId,
          selection: body.workspace.selection,
        })
      : await bindScratchTask(binding)
  }

  const boundWorkspace = conversationForResume?.workspace

  if (!body.resume && teamId && boundWorkspace?.projectId && boundWorkspace.workspaceId) {
    const { requireProjectWorkspace } = await import('@/lib/agent/projects/workspaces')
    const row = await requireProjectWorkspace(
      { teamId, ownerId: runOwnerUserId },
      boundWorkspace.projectId,
      boundWorkspace.workspaceId,
    )

    if (row.retention)
      throw new AppError(
        409,
        'project_workspace_retained',
        'Recreate the retained workspace before sending another message.',
      )
  }

  if (
    !body.resume &&
    (conversationForResume?.workspace?.workspaceId ||
      conversationForResume?.workspace?.scratchId) &&
    conversationForResume.workspace.state !== 'ready'
  ) {
    if (!teamId || runOwnerUserId !== userId)
      throw new AppError(
        409,
        'project_workspace_not_ready',
        'The task owner must prepare the workspace.',
      )
    const { prepareProjectTask } = await import('@/lib/agent/projects/task-binding')
    const preparation = await beginProjectPreparation(
      { teamId, ownerId: userId },
      id,
      streamId,
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'project_preparation_pending') return null
      throw error
    })

    if (!preparation) return c.json({ status: 'preparing' }, 202)
    try {
      await persistAcceptedConversationTurn({
        sessionId: id,
        userId,
        teamId,
        messages: clientView,
        firstMessage: getFirstUserMessage(clientView),
        locale,
        credentialAccess: undefined,
        source: 'app',
        agentRuntime: body.agentRuntime,
        runtimeId: conversationForResume.runtimeId,
      })
      conversationForResume = await prepareProjectTask(
        { teamId, ownerId: userId },
        conversationForResume,
        preparation.assertContinue,
        true,
      )
      await preparation.ready()
    } catch (error) {
      if (error instanceof AppError && error.code === 'project_preparation_pending') {
        try {
          await preparation.pending()

          return c.json({ status: 'preparing' }, 202)
        } catch (pendingError) {
          await preparation.failed(pendingError)
        }
      }
      await preparation.failed(error)
    }
  }

  const kubeContext = sanitizeKubeContextHeader(c.req.header('X-Atlas-Kube-Context'))
  const requestedCredentialAccess =
    body.credentialAccess !== undefined && !readOnlyResume && runOwnerUserId === userId
      ? await resolveAgentCredentialAccess({
          teamId,
          userId,
          selection: body.credentialAccess,
          stored: conversationForResume?.credentialAccess,
          kubeContext,
        })
      : null
  const runKey = agentRunKey(runOwnerUserId, streamId)
  const existingRun = agentRuns.get(runKey)
  const resumeParams = {
    requestId,
    userId,
    runOwnerUserId,
    sessionId: id,
    teamId,
    streamId,
    body,
    readOnlyResume,
    conversation: conversationForResume,
    clientView,
    credentialAccess: requestedCredentialAccess?.access,
    context: queuedChatContext(c, locale, body, kubeContext),
  }

  if (existingRun) {
    const attached = handleExistingRun(existingRun, resumeParams)

    if (attached) return attached
  }
  if (body.resume) {
    if (
      teamId &&
      runOwnerUserId === userId &&
      conversationForResume?.workspace?.state === 'preparing' &&
      (await projectPreparationIsPending({ teamId, ownerId: userId }, id, streamId))
    )
      return c.json({ status: 'preparing' }, 202)

    return await resumeFromRedisOrThrow(resumeParams)
  }
  if (
    conversationForResume?.projectOrganization?.settledAt ||
    conversationForResume?.projectOrganization?.snoozedUntil
  ) {
    await agentConversations().updateOne(
      { sessionId: id, userId: runOwnerUserId, teamId },
      {
        $set: { projectOrganization: { settledAt: null, snoozedUntil: null } },
        $unset: { projectSettlementActions: '' },
      },
    )
  }
  const pickedProviderConnectionId = body.providerConnectionId?.trim()
  const boundProviderConnectionId =
    pickedProviderConnectionId ||
    (conversationForResume ? await boundProviderConnectionIdOf(conversationForResume) : undefined)
  const requestedRuntimeId = body.runtimeId

  if (boundProviderConnectionId && !readOnlyResume) {
    // A key is billed to its team: with no team verified for this member (one who left
    // it), the turn must not run at all, and never without the key.
    if (!teamId) throw providerAccessRevoked()
    const { connection } = pickedProviderConnectionId
      ? await requireProviderAccess(userId, teamId, boundProviderConnectionId, 'use')
      : await requireBoundProviderAccess(userId, teamId, boundProviderConnectionId)
    // Before the runtime checks: a key picked with another agent is refused for the key,
    // not for that agent's sign-in.
    const harness = body.agentRuntime ?? conversationForResume?.agentRuntime

    if (harness) assertHarnessCanUseConnection(connection, harness)
  }
  // Someone was asked to sign this agent in: the send waits for them.
  const chatRuntime =
    (await queueForSignIn(resumeParams)) ??
    (await resolveConversationChatRuntime(teamId, conversationForResume, {
      userId,
      sessionId: id,
      ...(body.agentRuntime ? { runtime: body.agentRuntime } : {}),
      ...(requestedRuntimeId ? { runtimeId: requestedRuntimeId } : {}),
    }).catch((error: unknown) => queueForWaitingRuntime(error, resumeParams)))

  if (isQueued(chatRuntime)) return queuedChatReply(body, queuedReply(streamId, chatRuntime))
  const runtimeProvider = chatRuntime.runtime
  const runtimeModelId = chatRuntime.runtime
  let releaseAgentRunClaim: (() => void) | null = null
  let queuedItem: PendingUserMessage | undefined

  // The runtime says whether it can take work; a new message also holds the session claim.
  const runtimeSnapshot = conversationForResume?.claudeCodePreview
    ? await conversationExecutionState(conversationForResume)
    : undefined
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

      return attached ?? (await resumeFromRedisOrThrow(resumeParams))
    }
    const queue = await admitQueueableChat({ ...resumeParams, snapshot: runtimeSnapshot })

    if (queue?.mode === 'queued') return queuedChatReply(body, { status: 'queued', streamId })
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
      throw new AppError(400, 'invalid_request', 'An agent conversation is missing its Team scope.')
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

    return streamAgentRunResponse(run, body.resumeFrom)
  } catch (err) {
    releaseAgentRunClaim?.()
    throw err
  }
})
