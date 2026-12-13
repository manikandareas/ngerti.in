import { randomUUID } from 'node:crypto'
import { getConversationBySessionId } from '@/lib/agent/db'
import { boundProviderConnectionId } from '@/lib/agent/db/credential-source'
import {
  requireHarnessConnection,
  providerAccessRevoked,
  requireBoundProviderAccess,
} from '@/lib/agent/providers'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { restoreArchivedForTurn } from './turn-unarchive'

import type { TriggerRunParams } from './trigger-run-params'

export async function prepareTriggerRun(params: TriggerRunParams) {
  const { userId, teamId, sessionId, messages, firstMessage } = params
  const conversationOwnerUserId = params.conversationOwnerUserId ?? userId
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
  const existingConversation = await fallBackBeforeTurn(
    await getConversationBySessionId(sessionId),
    userId,
    true,
  )
  const effectiveProviderConnectionId =
    params.providerConnectionId ??
    (existingConversation ? await boundProviderConnectionId(existingConversation) : undefined)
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
