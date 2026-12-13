import { AppError } from '@/lib/errors'
// The detached execution of an accepted /agent/chat turn: persist the user
// turn, run the model and pump its frames into the run. Split from
// routes-chat-post.ts so the route reads as request orchestration and stays
// within the file-size budget.

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { prepareProviderTurnDispatch, requireHarnessConnection } from '@/lib/agent/providers'
import { recordRuntimeTurnUsage } from '@/lib/agent/turn-usage-record'
import { noteLostTurn } from '@/lib/agent/undelivered-send'
import { previewMcpBaseUrl } from '@/lib/claude-code-preview/credentials-mcp'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'

import { isFirstTurn } from './chat-permission-mode'
import { runClaudeCodePreviewChatTurn } from './chat-preview-turn'
import { decisionReplyOf } from './decision-reply'
import {
  appendAgentRunDone,
  appendAgentRunError,
  appendAgentRunPhase,
  finishAgentRun,
} from './run-frames'
import { traceAgentChatError, traceAgentChatRefusal } from './trace'
import { persistAcceptedConversationTurn } from './transcript'
import { restoreArchivedSession } from './turn-unarchive'

import type { SlackMirrorPayload } from './chat-slack-bound'
import type { AgentChatBody, AgentRun, InternalChatCtx } from './types'
import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { SpanLike } from '@/lib/agent/tracing'
import type { ConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { SlackAgentThread } from '@/lib/slack/agent-bot'
import type { UIMessage } from 'ai'

export type SlackBoundTurn = {
  thread: SlackAgentThread
  runOwnerUserId: string
  userName: string
  /** Null for continuations and duplicate retries — reply mirroring only. */
  mirror: SlackMirrorPayload | null
}

type AcceptedTurn = {
  body: AgentChatBody
  teamId: string | undefined
  messages: UIMessage[]
  firstMessage: string
  locale: string
  credentialAccess: AgentCredentialAccess | undefined
  chatRuntime: ConversationChatRuntime
}

/** Store the app's user turn: the conversation shell, the message, the transcript. */
export function persistAppTurn(userId: string, turn: AcceptedTurn) {
  return persistAcceptedConversationTurn({
    sessionId: turn.body.id,
    userId,
    teamId: turn.teamId,
    messages: turn.messages,
    firstMessage: turn.firstMessage,
    locale: turn.locale,
    credentialAccess: turn.credentialAccess,
    source: 'app',
    agentRuntime: turn.chatRuntime.runtime,
    runtimeId: turn.chatRuntime.runtimeId,
    runtimeLabel: turn.chatRuntime.runtimeLabel,
  })
}

export function launchAcceptedChatTurn(args: {
  run: AgentRun
  chatCtx: InternalChatCtx
  chatSpan: SpanLike
  body: AgentChatBody
  teamId: string | undefined
  messages: UIMessage[]
  firstMessage: string
  locale: string
  credentialAccess: AgentCredentialAccess | undefined
  credentialAccessRequested: boolean
  /** Session claim held for every Claude Code or Slack-bound turn. */
  releaseClaim: (() => void) | null
  /** Historical compatibility; external channel mirroring is retired. */
  slack?: SlackBoundTurn | null
  chatRuntime: ConversationChatRuntime
  /** The message this turn runs, and whether it was sent just now (see PreviewChatTurnArgs). */
  queued?: PendingUserMessage
  direct?: boolean
  /** A new conversation's turn, already stored by the route before the run was accepted. */
  storedTurn?: { isNew: boolean } | null
  /** Explicit ProviderConnection ID bound to this turn/conversation. */
  providerConnectionId?: string
}): void {
  const { run, chatCtx, chatSpan, body, teamId, messages, chatRuntime } = args
  const sessionId = body.id

  void trackAgentProducer(async () => {
    let providerTurn: Awaited<ReturnType<typeof prepareProviderTurnDispatch>> | undefined

    try {
      requireHarnessConnection(chatRuntime.runtime, teamId ? args.providerConnectionId : undefined)
      if (args.providerConnectionId && teamId) {
        providerTurn = await prepareProviderTurnDispatch({
          actorId: chatCtx.userId,
          teamId,
          connectionId: args.providerConnectionId,
          runId: run.streamId,
          // A runtime on another host gets the public backend, as for MCP and skills.
          backendBaseUrl:
            previewMcpBaseUrl(chatRuntime.endpoint.external, chatRuntime.endpoint.backendUrl) ??
            config.auth.publicBaseUrl,
          harness: chatRuntime.endpoint.provider ?? 'claude-code',
        })
      }
      appendAgentRunPhase(run, 'saving-turn')
      void restoreArchivedSession(sessionId, 'user')
      // The user-turn persist joins the parallel prep group: handleChatRequest
      // awaits it before anything that needs the write to have landed
      // (default-credential persist on a new conversation, telemetry, title
      // generation), overlapping it with the rest of turn prep.
      const persisted =
        args.storedTurn !== undefined
          ? Promise.resolve(args.storedTurn)
          : persistAppTurn(run.userId, args)
      const isNewConversationPromise = persisted
        .then((acceptedTurn) => acceptedTurn?.isNew ?? false)
        .catch((err: unknown) => {
          traceAgentChatError('agent.chat.accepted_turn_persist.error', err, run.trace, {
            credential_access_requested: args.credentialAccessRequested,
            message_count: messages.length,
          })
          // The runtime cannot run on a process-local guess: the durable
          // conversation runtime binding must exist before ACP is prompted.
          throw err
        })

      if (!teamId) throw new Error('An agent conversation is missing its Team scope.')
      // Settings picked before the conversation existed: keep only what the
      // runtime offers, so session creation never meets a value it refuses.
      // Only the owner's first turn chooses them.
      const { runtimeId } = chatRuntime
      const initialPick =
        body.initialSessionConfig &&
        runtimeId &&
        chatCtx.userId === run.userId &&
        isFirstTurn(body, null)
          ? offeredSessionConfig(
              (model) => runtimeModelCatalog(teamId, runtimeId, model, run.userId, args.providerConnectionId),
              body.initialSessionConfig,
            ).then(
              ({ kept }) => kept,
              () => {},
            )
          : undefined

      await isNewConversationPromise
      // The owner's explicit pick binds the conversation, so later turns recheck the same connection.
      const picked = body.providerConnectionId?.trim()

      if (picked && chatCtx.userId === run.userId)
        await agentConversations().updateOne(
          { sessionId, teamId, userId: run.userId },
          { $set: { providerConnectionId: picked } },
        )
      const kept = await initialPick

      if (
        body.launchIntent === 'code' &&
        body.initialSessionConfig &&
        Object.entries(body.initialSessionConfig).some(
          ([key, value]) =>
            value !== 'default' && kept?.[key as keyof typeof body.initialSessionConfig] !== value,
        )
      )
        throw new AppError(
          409,
          'project_model_unavailable',
          'The selected model settings are no longer available on this connection.',
        )
      if (kept && Object.keys(kept).length)
        await keepFirstSessionPick(sessionId, teamId, kept, {
          actorId: run.userId,
          via: 'new_chat',
          ...(chatCtx.client ? { client: chatCtx.client } : {}),
        })
      // The task's folder is fixed before its first session exists, by its owner only.
      if (
        body.workspace &&
        !body.workspace.projectId &&
        !body.workspace.scratch &&
        runtimeId &&
        chatCtx.userId === run.userId &&
        isFirstTurn(body, null)
      )
        await agentConversations().updateOne(
          {
            sessionId,
            teamId,
            userId: run.userId,
            workspace: { $exists: false },
            claudeCodePreview: { $exists: false },
          },
          { $set: { workspace: { kind: 'folder', path: body.workspace.path, runtimeId } } },
        )
      const outcome = await runClaudeCodePreviewChatTurn({
        run,
        sessionId,
        teamId,
        userId: run.userId,
        actorUserId: chatCtx.userId,
        origin: chatCtx.agentOrigin,
        // The signed-in member posting from the app.
        humanTurn: true,
        messages,
        firstMessage: args.firstMessage,
        locale: args.locale,
        endpoint: chatRuntime.endpoint,
        ...(providerTurn
          ? {
              providerConnectionId: providerTurn.connection.connectionId,
              providerAdapterEnv: providerTurn.adapterEnv,
            }
          : {}),
        onTurnUsage: (report) => {
          recordRuntimeTurnUsage({
            sessionId,
            userId: run.userId,
            teamId,
            provider: chatRuntime.endpoint.provider ?? 'claude-code',
            ...report,
            actorUserId: chatCtx.userId,
            turnSource: 'app',
            runtimeId: chatRuntime.endpoint.runtimeId,
            deviceId: chatRuntime.endpoint.local?.deviceId,
          })
        },
        localToolsEnabled: chatCtx.localToolsEnabled,
        secretCardEnabled: chatCtx.secretCardEnabled,
        decisionReplyTo: decisionReplyOf(body),
        ...(args.queued ? { queued: args.queued, direct: args.direct } : {}),
        ...(body.continueAfterInterruption
          ? { resume: { ...(body.resumeReason ? { reason: body.resumeReason } : {}) } }
          : {}),
        ...(chatCtx.kubeContext ? { kubeContext: chatCtx.kubeContext } : {}),
        ...(chatCtx.diagramId ? { diagramId: chatCtx.diagramId } : {}),
        currentUrl: chatCtx.currentUrl,
      })

      // Not awaited: it waits for the computer to come back, which may be never.
      if (outcome === 'connection-lost')
        void noteLostTurn({ userId: run.userId, teamId, targetSessionId: sessionId })
      chatSpan.end()
    } catch (err) {
      const event = { error: 'agent.chat.request.error', queued: 'agent.chat.request.queued' }

      traceAgentChatRefusal(event, err, run.trace, {
        provider: chatRuntime.runtime,
        model_id: chatRuntime.runtime,
        aborted: run.abortController.signal.aborted,
        frame_count: run.frames.length,
        last_finish_reason: run.lastFinishReason,
      })
      chatSpan.end()
      if (!run.abortController.signal.aborted) {
        appendAgentRunError(run, err)
        appendAgentRunDone(run)
      }
      finishAgentRun(run)
    } finally {
      providerTurn?.release()
      args.releaseClaim?.()
    }
  })
}
