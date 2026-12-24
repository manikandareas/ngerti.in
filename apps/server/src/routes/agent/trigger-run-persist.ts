import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { logError } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'

import { ensurePreviewChannelCredentialsSafe } from './chat-preview-credentials'
import { appendAgentRunPhase } from './run-frames'
import { persistAcceptedConversationTurn } from './transcript'

import type { TriggerRunParams } from './trigger-run-params'
import type { prepareTriggerRun } from './trigger-run-prepare'
import type { AgentRun } from './types'

type TriggerContext = Awaited<ReturnType<typeof prepareTriggerRun>>

function persistTriggerInput(params: TriggerRunParams, context: TriggerContext) {
  const {
    userId,
    teamId,
    sessionId,
    messages,
    firstMessage,
    conversationOwnerUserId,
    source,
    locale,
    requestId,
    streamId,
    heartbeat,
    isPotentialNewConversation,
    effectiveProviderConnectionId,
    chatRuntime,
  } = context

  if (heartbeat || params.guardedTurn?.proactive) return Promise.resolve(false)

  return persistAcceptedConversationTurn({
    sessionId,
    userId: conversationOwnerUserId,
    teamId,
    messages,
    firstMessage,
    locale,
    credentialAccess: conversationOwnerUserId === userId ? params.credentialAccess : undefined,
    source,
    trigger: params.trigger,
    client: params.client,
    agentRuntime: chatRuntime.runtime,
    runtimeId: chatRuntime.runtimeId,
    runtimeLabel: chatRuntime.runtimeLabel,
    runtimeBinding: chatRuntime.authorization?.binding,
    providerConnectionId: params.parentSessionId ? undefined : effectiveProviderConnectionId,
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
}

export async function prepareTriggerPrompt(
  params: TriggerRunParams,
  context: TriggerContext,
  run: AgentRun,
) {
  const {
    userId,
    teamId,
    sessionId,
    source,
    channelDefaults,
    fullAccessDefault,
    conversationOwnerUserId,
    mcpFirstTurn,
    requestId,
    chatRuntime,
  } = context

  if (fullAccessDefault) await initializeSessionBypass(sessionId, userId, true)
  appendAgentRunPhase(run, 'saving-turn')
  const isNewConversationPromise = persistTriggerInput(params, context)

  if (!teamId) throw new Error('An agent conversation is missing its Team scope.')
  const [isNew, , slackThread] = await Promise.all([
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
  if (params.initialSessionConfig && isNew)
    await keepFirstSessionPick(sessionId, teamId, params.initialSessionConfig, {
      actorId: params.userId,
      via: source === 'mcp' ? 'mcp_ask' : 'trigger',
      ...(params.client?.name ? { client: params.client.name.slice(0, 80) } : {}),
    })
  await chatRuntime.authorization?.confirm()

  return { teamId, slackThread }
}
