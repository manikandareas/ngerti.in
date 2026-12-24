import { startTraceSpan } from '@/lib/agent/tracing'
import { recordRuntimeTurnUsage } from '@/lib/agent/turn-usage-record'
import { registry } from '@/lib/claude-code-preview/agent-chat-registry'
import { AppError } from '@/lib/errors'
import { isManagedConnection } from '@/lib/managed-ai/catalog'

import { runClaudeCodePreviewChatTurn } from './chat-preview-turn'
import { HEADLESS_TURN_DEADLINE_MS } from './constants'
import { appendAgentRunDone, appendAgentRunError, finishAgentRun } from './run-frames'
import { HUMAN_SENDER_SOURCES, attachAgentRunFrameSink, createAgentRun } from './run-registry'
import { prepareSessionProvider } from './session-provider'
import { recordTriggerRunFailure } from './trigger-run-observability'
import { prepareTriggerPrompt } from './trigger-run-persist'
import { prepareTriggerRun } from './trigger-run-prepare'
import { acceptAgentRun } from './turn-start-frame'

import type { AgentRunOutcome } from './run-pump-helpers'
import type { TriggerRunParams } from './trigger-run-params'
import type { AgentRun, AgentRunTrace } from './types'

export type { AgentRunFrameSink } from './run-registry'

type TriggerContext = Awaited<ReturnType<typeof prepareTriggerRun>>
type ProviderTurn = Awaited<ReturnType<typeof prepareSessionProvider>>

function startTrigger(params: TriggerRunParams, context: TriggerContext) {
  const {
    userId,
    teamId,
    sessionId,
    messages,
    conversationOwnerUserId,
    source,
    locale,
    requestId,
    streamId,
    heartbeat,
    isPotentialNewConversation,
    runtimeProvider,
    runtimeModelId,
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

  return { run, runTrace, chatSpan, attachFrameSink }
}

function runPrompt(
  params: TriggerRunParams,
  context: TriggerContext,
  { run, attachFrameSink }: ReturnType<typeof startTrigger>,
  { teamId, slackThread }: Awaited<ReturnType<typeof prepareTriggerPrompt>>,
  providerTurn: ProviderTurn,
) {
  const {
    userId,
    sessionId,
    conversationOwnerUserId,
    source,
    channelDefaults,
    messages,
    firstMessage,
    locale,
    chatRuntime,
  } = context

  return runClaudeCodePreviewChatTurn({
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
}

/**
 * Execute an agent session on behalf of a trigger (cron or webhook).
 * Runs to completion without returning an HTTP stream to the trigger caller,
 * while still creating the same resumable AgentRun used by the interactive UI.
 * Slack sessions can therefore be opened mid-run from Ngertiin and observe the
 * accepted user turn plus live model/tool output.
 */
export async function executeAgentForTrigger(params: TriggerRunParams): Promise<AgentRunOutcome> {
  const context = await prepareTriggerRun(params)
  const { userId, teamId, source, heartbeat, effectiveProviderConnectionId, chatRuntime } = context
  const started = startTrigger(params, context)
  const { run, runTrace, chatSpan } = started
  let completed = false
  let providerTurn: ProviderTurn

  try {
    const provider = {
      actorId: userId,
      teamId,
      connectionId: effectiveProviderConnectionId,
      run,
      chatRuntime,
      trigger: params,
    }
    const managed =
      effectiveProviderConnectionId && isManagedConnection(effectiveProviderConnectionId)

    if (!managed) providerTurn = await prepareSessionProvider(provider)
    const prompt = await prepareTriggerPrompt(params, context, run)

    if (managed) providerTurn = await prepareSessionProvider(provider)
    await params.guardedTurn?.beforePrompt()
    const ended = await runPrompt(params, context, started, prompt, providerTurn)

    chatSpan.end()

    completed = ended !== 'connection-lost'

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
    await providerTurn?.release(completed)
  }
}

export type { TriggerRunParams } from './trigger-run-params'
