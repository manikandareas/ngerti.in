import { requireCurrentActors } from '@/lib/entitlements/membership'
import { randomUUID } from 'node:crypto'
import { getConversationBySessionId } from '@/lib/agent/db'
import { boundProviderConnectionId } from '@/lib/agent/db/credential-source'
import {
  requireHarnessConnection,
  providerAccessRevoked,
  requireBoundProviderAccess,
} from '@/lib/agent/providers'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { restoreArchivedForTurn } from './turn-unarchive'

import type { TriggerRunParams } from './trigger-run-params'

export async function prepareTriggerRun(params: TriggerRunParams) {
  const { userId, teamId, sessionId, messages, firstMessage } = params
  const conversationOwnerUserId = params.conversationOwnerUserId ?? userId

  await requireCurrentActors(teamId, [userId, conversationOwnerUserId])
  const source = params.source ?? 'agent.trigger'
  const channelDefaults = source === 'discord.agent' || source === 'slack.agent'
  const fullAccessDefault =
    source !== 'agent.resource' && (channelDefaults || (params.origin ?? 'user') !== 'user')
  const locale = params.locale ?? 'en-US'
  const requestId = randomUUID()
  const streamId = params.guardedTurn?.streamId ?? randomUUID()
  const heartbeat = params.guardedTurn?.kind === 'heartbeat'
  const isPotentialNewConversation = messages.length === 1 && messages[0]?.role === 'user'
  // Callers hold the session's run claim before an existing conversation runs.
  // Background work always stays on the reviewed destination, including queued fires.
  const existingConversation = await getConversationBySessionId(sessionId)

  if (
    existingConversation &&
    (existingConversation.userId !== conversationOwnerUserId ||
      existingConversation.teamId !== teamId)
  )
    throw providerAccessRevoked()
  const inherited =
    existingConversation ??
    (params.parentSessionId
      ? {
          sessionId,
          teamId,
          userId: conversationOwnerUserId,
          parentSessionId: params.parentSessionId,
        }
      : undefined)
  const saved = inherited ? await boundProviderConnectionId(inherited) : undefined

  if (
    (inherited && params.providerConnectionId && params.providerConnectionId !== saved) ||
    (params.runtimeId &&
      existingConversation?.runtimeId &&
      params.runtimeId !== existingConversation.runtimeId)
  )
    throw providerAccessRevoked()
  const effectiveProviderConnectionId = saved ?? params.providerConnectionId
  const effectiveRuntimeId = params.runtimeId

  if (effectiveProviderConnectionId) {
    // Recheck provider access before runtime resolution so a revoked connection
    // never wakes a runtime or falls back silently; without a verified team, never run.
    if (!teamId) throw providerAccessRevoked()
    await requireBoundProviderAccess(userId, teamId, effectiveProviderConnectionId)
  }
  const chatRuntime = await resolveConversationChatRuntime(teamId, existingConversation, {
    userId,
    providerConnectionId: effectiveProviderConnectionId,
    ownerUserId: conversationOwnerUserId,
    execution: {
      previous: existingConversation,
      privateChat: params.privateChat || params.guardedTurn?.proactive,
      participants: params.channelActors,
      parentSessionId: params.parentSessionId,
      model:
        params.initialSessionConfig?.model ?? existingConversation?.initialSessionConfig?.model,
    },
    sessionId,
    source,
    ...(effectiveRuntimeId ? { runtimeId: effectiveRuntimeId } : {}),
  })
  const runtimeProvider = chatRuntime.runtime

  requireHarnessConnection(chatRuntime.runtime, effectiveProviderConnectionId)
  const runtimeModelId = chatRuntime.runtime

  await restoreArchivedForTurn(existingConversation, params.origin ?? 'user')
  // A conversation opened over MCP starts with the app's default selection, as a
  // new chat does; a Task under a Bot uses the Bot's instead.
  const mcpFirstTurn = source === 'mcp' && !existingConversation && !params.parentSessionId

  return {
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
  }
}
