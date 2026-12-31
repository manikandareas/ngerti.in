import { resolveForNewSession } from '@/lib/agent/memory-slots/session-stamp'

import { fallbackTitle } from '../title-fallback'

import { initialReadGrants } from './access'
import { agentConversations, withTeamScope } from './shared'
import { initialWatcherIds } from './watch'

import type { ConversationShellInput } from './conversation-shell-input'

export async function upsertConversationShell(
  data: ConversationShellInput,
  session?: import('mongodb').ClientSession,
): Promise<{ isNew: boolean }> {
  const now = new Date()
  // MongoDB rejects the same field appearing in both $setOnInsert and $set
  // ("Updating the path 'title' would create a conflict at 'title'", error
  // code 40). When data.title is truthy, $set.title fires, so don't also
  // include title in $setOnInsert. When data.title is empty (preserveTitle
  // path), $set doesn't touch title, so $setOnInsert can default it.
  const setOnInsert: Record<string, unknown> = {
    sessionId: data.sessionId,
    userId: data.userId,
    // Immutable memory-backend stamp (SPI decision 4 / A3): lives ONLY in
    // $setOnInsert so later upserts can never re-route a running session.
    memoryProvider: resolveForNewSession({ teamId: data.teamId ?? null }).providerId,
    firstMessage: data.firstMessage.slice(0, 500),
    messageCount: 0,
    createdAt: now,
    watcherIds: initialWatcherIds(data.userId, data),
    ...initialReadGrants(data.source, data.parentGrants),
    ...(data.agentRuntime ? { agentRuntime: data.agentRuntime } : {}),
    ...(data.runtimeId ? { runtimeId: data.runtimeId, runtimeLabel: data.runtimeLabel } : {}),
    ...(data.initialSessionConfig ? { initialSessionConfig: data.initialSessionConfig } : {}),
    ...(data.parentSessionId ? { parentSessionId: data.parentSessionId } : {}),
    ...(data.delegation ? { delegation: data.delegation } : {}),
    ...(data.projectBot ? { projectBot: data.projectBot } : {}),
    ...(data.projectAssignment ? { projectAssignment: data.projectAssignment } : {}),
    ...(data.botCreation ? { botCreation: data.botCreation } : {}),
    ...(data.originChannelIds?.length ? { originChannelIds: data.originChannelIds } : {}),
    ...(data.kind ? { kind: data.kind } : {}),
    ...(data.privateChiefChatFor
      ? { agentSessionIds: [data.privateChiefChatFor], chiefPrivate: true }
      : {}),
    ...(data.bot
      ? {
          avatar: data.bot.avatar,
          ...(data.bot.background ? { avatarBackground: data.bot.background } : {}),
          titleManuallySet: true,
          timelineEvents: [data.bot.change],
        }
      : {}),
    ...(data.instructions ? { instructions: data.instructions } : {}),
    ...(data.managedOffer ? { managedOffer: data.managedOffer } : {}),
    ...(data.botOnboarding ? { botOnboarding: data.botOnboarding } : {}),
    ...(data.workspace ? { workspace: data.workspace } : {}),
    ...(data.runtimeBinding ? { runtimeBinding: data.runtimeBinding } : {}),
    ...(data.providerConnectionId && (data.projectFork || data.runtimeBinding || data.bot)
      ? { providerConnectionId: data.providerConnectionId }
      : {}),
    ...(data.projectFork ? { projectFork: data.projectFork } : {}),
    metadata: {
      locale: data.locale,
      provider: data.provider,
      ...(data.source ? { source: data.source } : {}),
      ...(data.trigger ? { trigger: data.trigger } : {}),
      ...(data.client ? { client: data.client } : {}),
    },
  }

  if (!data.title) {
    setOnInsert.title = fallbackTitle(data.firstMessage)
  }
  const result = await agentConversations().updateOne(
    withTeamScope({ sessionId: data.sessionId, userId: data.userId }, data.teamId),
    session || data.delegation || data.botCreation || data.projectFork || data.projectAssignment
      ? {
          $setOnInsert: {
            ...setOnInsert,
            lastActiveAt: now,
            ...(data.teamId ? { teamId: data.teamId } : {}),
            ...(data.title ? { title: data.title } : {}),
            ...(data.credentialAccess ? { credentialAccess: data.credentialAccess } : {}),
          },
        }
      : {
          $setOnInsert: setOnInsert,
          $set: {
            lastActiveAt: now,
            ...(data.teamId ? { teamId: data.teamId } : {}),
            ...(data.title ? { title: data.title } : {}),
            ...(data.credentialAccess ? { credentialAccess: data.credentialAccess } : {}),
          },
        },
    { upsert: true, ...(session ? { session } : {}) },
  )

  return { isNew: result.upsertedCount > 0 }
}
