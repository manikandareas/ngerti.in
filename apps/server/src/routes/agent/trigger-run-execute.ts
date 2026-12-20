import { config } from '@/config'
import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { prepareProviderTurnDispatch } from '@/lib/agent/providers'
import { startTraceSpan } from '@/lib/agent/tracing'
import { recordRuntimeTurnUsage } from '@/lib/agent/turn-usage-record'
import { registry } from '@/lib/claude-code-preview/agent-chat-registry'
import { previewMcpBaseUrl } from '@/lib/claude-code-preview/credentials-mcp'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { ensurePreviewChannelCredentialsSafe } from './chat-preview-credentials'
import { runClaudeCodePreviewChatTurn } from './chat-preview-turn'
import { HEADLESS_TURN_DEADLINE_MS } from './constants'
import {
  appendAgentRunDone,
  appendAgentRunError,
  appendAgentRunPhase,
  finishAgentRun,
} from './run-frames'
import { HUMAN_SENDER_SOURCES, attachAgentRunFrameSink, createAgentRun } from './run-registry'
import { persistAcceptedConversationTurn } from './transcript'
import { recordTriggerRunFailure } from './trigger-run-observability'
import { acceptAgentRun } from './turn-start-frame'
import type { AgentRunOutcome } from './run-pump-helpers'
import type { AgentRun, AgentRunTrace } from './types'

import type { TriggerRunParams } from './trigger-run-params'
import { prepareTriggerRun } from './trigger-run-prepare'

export type { AgentRunFrameSink } from './run-registry'

/**
 * Execute an agent session on behalf of a trigger (cron or webhook).
 * Runs to completion without returning an HTTP stream to the trigger caller,
 * while still creating the same resumable AgentRun used by the interactive UI.
 * Slack sessions can therefore be opened mid-run from Ngertiin and observe the
 * accepted user turn plus live model/tool output.
 */
export async function executeAgentForTrigger(params: TriggerRunParams): Promise<AgentRunOutcome> {
  const context = await prepareTriggerRun(params)
  const {
    userId,
    teamId,
    sessionId,
    messages,
    firstMessage,
    conversationOwnerUserId,
    source,
    channelDefaults,
    fullAccessDefault,
    locale,
    requestId,
    streamId,
    heartbeat,
    isPotentialNewConversation,
    effectiveProviderConnectionId,
    chatRuntime,
    runtimeProvider,
    runtimeModelId,
    mcpFirstTurn,
  } = context

  const chatSpan = startTraceSpan({
    name: 'turn',
    type: 'task',
    metadata: {
      route: source,
      requestId,
      userId,
      conversationOwnerUserId,
      sessionId,
      teamId,
      streamId,
      locale,
      provider: runtimeProvider,
      modelId: runtimeModelId,
      isNewConversation: isPotentialNewConversation,
      messageCount: messages.length,
    },
  })

  // The live run belongs to the same durable conversation/session that the
  // desktop observes, even when a teammate is the actor for this turn.
  const runTrace: AgentRunTrace = {
    requestId,
    userId,
    sessionId,
    ...(teamId ? { teamId } : {}),
    streamId,
    route: source,
    method: 'TRIGGER',
    chatSpan,
  }
  const run = createAgentRun(conversationOwnerUserId, sessionId, streamId, runTrace, {
    channelIds: params.channelIds,
    channelWoken: params.channelWoken,
    heartbeat,
    proactive: params.guardedTurn?.proactive,
  })

  // Every caller of this function is headless — nobody on the other end can
  // press Stop, so the turn needs an outer bound of its own.
  run.deadlineAt = Date.now() + HEADLESS_TURN_DEADLINE_MS
  acceptAgentRun(run, messages)

  const attachFrameSink = (target: AgentRun) => {
    if (!params.frameSink) return
    attachAgentRunFrameSink(target, params.frameSink, 'agent.trigger.frame_sink.error', {
      request_id: requestId,
      session_id: sessionId,
      stream_id: target.streamId,
      source,
    })
  }

  attachFrameSink(run)

  let providerTurn: Awaited<ReturnType<typeof prepareProviderTurnDispatch>> | undefined

  try {
    if (effectiveProviderConnectionId && teamId) {
      providerTurn = await prepareProviderTurnDispatch({
        actorId: userId,
        participants: chatRuntime.authorization?.actors,
        proxyModels: chatRuntime.authorization?.proxyModels,
        teamId,
        connectionId: effectiveProviderConnectionId,
        runId: streamId,
        // A runtime on another host gets the public backend, as for MCP and skills.
        backendBaseUrl:
          previewMcpBaseUrl(chatRuntime.endpoint.external, chatRuntime.endpoint.backendUrl) ??
          config.auth.publicBaseUrl,
        harness: chatRuntime.endpoint.provider ?? 'claude-code',
      })
    }
    if (fullAccessDefault) await initializeSessionBypass(sessionId, userId, true)
    appendAgentRunPhase(run, 'saving-turn')
    const isNewConversationPromise =
      heartbeat || params.guardedTurn?.proactive
        ? Promise.resolve(false)
        : persistAcceptedConversationTurn({
            sessionId,
            userId: conversationOwnerUserId,
            teamId,
            messages,
            firstMessage,
            locale,
            credentialAccess:
              conversationOwnerUserId === userId ? params.credentialAccess : undefined,
            source,
            trigger: params.trigger,
            client: params.client,
            agentRuntime: chatRuntime.runtime,
            runtimeId: chatRuntime.runtimeId,
            runtimeLabel: chatRuntime.runtimeLabel,
            runtimeBinding: chatRuntime.authorization?.binding,
            providerConnectionId: params.parentSessionId
              ? undefined
              : effectiveProviderConnectionId,
            ...(params.parentSessionId ? { parentSessionId: params.parentSessionId } : {}),
          })
            .then((acceptedTurn) => acceptedTurn?.isNew ?? isPotentialNewConversation)
            .catch((err: unknown) => {
              logError('agent.trigger.accepted_turn_persist.error', err, {
                request_id: requestId,
                user_id: userId,
                session_id: sessionId,
                team_id: teamId,
                stream_id: streamId,
                source,
              })
              throw err
            })

    if (!teamId) throw new Error('An agent conversation is missing its Team scope.')
    const [, , slackThread] = await Promise.all([
      // The accepted-turn write stays authoritative: the preflight below is best-effort,
      // but a failed durable Claude conversation must still prevent the runtime prompt.
      isNewConversationPromise,
      ensurePreviewChannelCredentialsSafe({
        selectAllCredentials: channelDefaults,
        channelOriginated:
          channelDefaults || mcpFirstTurn || Boolean(params.slackReply ?? params.larkReply),
        sessionId,
        teamId,
        actorUserId: userId,
        conversationOwnerUserId,
        acceptedTurn: isNewConversationPromise,
        requestId,
        source,
      }),
      getSlackAgentThreadBySessionId(sessionId).catch(() => null),
    ])

    // Fixed before the first session exists, as the app's first-turn pick is.
    if (params.initialSessionConfig && (await isNewConversationPromise))
      await keepFirstSessionPick(sessionId, teamId, params.initialSessionConfig, {
        actorId: params.userId,
        via: source === 'mcp' ? 'mcp_ask' : 'trigger',
        ...(params.client?.name ? { client: params.client.name.slice(0, 80) } : {}),
      })
    await chatRuntime.authorization?.confirm()
    await params.guardedTurn?.beforePrompt()
    const ended = await runClaudeCodePreviewChatTurn({
      run,
      sessionId,
      teamId,
      userId: conversationOwnerUserId,
      actorUserId: userId,
      origin: params.origin ?? 'user',
      // Only bridges whose actor is the verified human sender act as that sender;
      // triggers, agent threads and resource events act as the session owner.
      humanTurn: HUMAN_SENDER_SOURCES.has(source),
      goalContinuation: params.guardedTurn?.kind === 'goal',
      groupRoutineChannelId: params.guardedTurn?.groupRoutineChannelId,
      channelInput: params.channelInput,
      messages,
      firstMessage,
      locale,
      endpoint: chatRuntime.endpoint,
      ...(providerTurn
        ? {
            providerConnectionId: providerTurn.connection.connectionId,
            providerAdapterEnv: providerTurn.adapterEnv,
          }
        : {}),
      onRunHandoff: attachFrameSink,
      onTurnUsage: (report) => {
        recordRuntimeTurnUsage({
          sessionId,
          userId: conversationOwnerUserId,
          teamId,
          provider: chatRuntime.endpoint.provider ?? 'claude-code',
          ...report,
          actorUserId: HUMAN_SENDER_SOURCES.has(source) ? userId : conversationOwnerUserId,
          turnSource: source,
          runtimeId: chatRuntime.endpoint.runtimeId,
          deviceId: chatRuntime.endpoint.local?.deviceId,
          ...(params.trigger ? { trigger: params.trigger } : {}),
        })
      },
      ...(channelDefaults || source === 'lark.agent' ? { channelTurn: true } : {}),
      ...(params.turnContext ? { turnContext: params.turnContext } : {}),
      ...(params.clientResendsRefusal ? { clientResendsRefusal: true } : {}),
      ...(slackThread
        ? {
            slackThread: {
              teamId: slackThread.slackWorkspaceId,
              channelId: slackThread.slackChannelId,
              threadTs: slackThread.slackThreadTs,
            },
          }
        : {}),
    })

    chatSpan.end()

    return { status: 'completed', finishReason: ended ?? 'stop' }
  } catch (err) {
    recordTriggerRunFailure(
      err,
      runTrace,
      source,
      teamId ? registry.connectionInfo(teamId, [chatRuntime.endpoint.url]) : {},
    )
    chatSpan.end()
    if (heartbeat && err instanceof AppError && err.code === 'routine_changed') {
      appendAgentRunDone(run)
    } else if (!run.abortController.signal.aborted) {
      appendAgentRunError(run, err)
      appendAgentRunDone(run)
    }
    finishAgentRun(run)
    throw err
  } finally {
    providerTurn?.release()
  }
}

export type { TriggerRunParams } from './trigger-run-params'
