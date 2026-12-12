import { agentConversations } from './db'
import { proactiveDedupeKey } from './proactive'
import { agentTriggers } from './trigger-db'

import type { HeartbeatScope } from './routine-heartbeat'

/** Whether `streamId` is the running check of this Bot's proactive Routine. */
export async function isProactiveTurn(scope: HeartbeatScope, streamId: string) {
  return !!(await agentTriggers().findOne(
    {
      teamId: scope.teamId,
      userId: scope.ownerId,
      targetSessionId: scope.sessionId,
      dedupeKey: proactiveDedupeKey(scope.sessionId),
      enabled: true,
      'heartbeatRun.streamId': streamId,
    },
    { projection: { _id: 1 } },
  ))
}

/**
 * The Bot's private chat with its owner: a channel whose only Bot is this one and
 * whose only person is the owner. Proactive messages belong there, where the owner reads.
 */
export async function privateBotChatId(teamId: string, ownerId: string, botSessionId: string) {
  const chat = await agentConversations().findOne(
    {
      teamId,
      userId: ownerId,
      kind: 'channel',
      agentSessionIds: [botSessionId],
      archivedAt: { $exists: false },
      $or: [{ generalAccess: { $exists: false } }, { generalAccess: 'none' }],
      participantIds: { $not: { $elemMatch: { $ne: ownerId } } },
    },
    { sort: { lastActiveAt: -1 }, projection: { sessionId: 1 } },
  )

  return chat?.sessionId
}

/** Where an accepted proactive message goes; without a private chat, the turn's own reply. */
export function proactiveDeliveryLine(chatId: string | undefined) {
  return chatId
    ? `When proactive_report answers deliver: true, write the message in your private chat with the owner: call channel_post with channelId ${chatId}. Text you write in this turn is not shown there.`
    : 'When proactive_report answers deliver: true, write the message as your reply in this turn.'
}
