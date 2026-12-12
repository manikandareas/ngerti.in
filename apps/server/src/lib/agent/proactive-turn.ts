import { agentConversations } from './db'
import { proactiveRoutineFilter } from './proactive'
import { agentTriggers } from './trigger-db'

import type { HeartbeatScope } from './routine-heartbeat'

/** Whether `streamId` is the running check of this Bot's proactive Routine. */
export async function isProactiveTurn(scope: HeartbeatScope, streamId: string) {
  return !!(await agentTriggers().findOne(
    {
      ...proactiveRoutineFilter(scope.teamId, scope.ownerId, scope.sessionId),
      enabled: true,
      'heartbeatRun.streamId': streamId,
    },
    { projection: { _id: 1 } },
  ))
}

/**
 * The Bot's private chat with its owner: a channel whose only Bot is this one and
 * whose only person is the owner. Only a user-initiated discussion opens this source chat.
 */
export async function privateBotChatId(teamId: string, ownerId: string, botSessionId: string) {
  const chat = await agentConversations().findOne(
    {
      teamId,
      userId: ownerId,
      kind: 'channel',
      agentSessionIds: [botSessionId],
      archivedAt: { $exists: false },
      group: { $ne: true },
      external: { $exists: false },
      generalAccess: 'none',
      parentSessionId: { $exists: false },
      participantIds: { $not: { $elemMatch: { $ne: ownerId } } },
    },
    { sort: { lastActiveAt: -1 }, projection: { sessionId: 1 } },
  )

  return chat?.sessionId
}
