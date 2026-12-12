import { agentConversations, agentMessages } from './shared'
import { messageWrites } from './transcript-message-writes'

import type { AgentConversation } from './shared'
import type { ClientSession } from 'mongodb'

/** The caller holds the transcript lock and the delivery transaction. Never run channel wake hooks. */
export async function appendPrivateBriefing(
  dm: AgentConversation,
  bot: AgentConversation,
  messageId: string,
  text: string,
  now: Date,
  session: ClientSession,
) {
  const { sessionId, userId, teamId } = dm
  const scope = { sessionId, userId }
  const last = await agentMessages().findOne(scope, {
    session,
    sort: { index: -1 },
    projection: { index: 1 },
  })
  const offset = (last?.index ?? -1) + 1
  const writes = await messageWrites(
    {
      ...scope,
      teamId,
      title: dm.title,
      firstMessage: text,
      messages: [
        {
          id: messageId,
          role: 'user',
          parts: [{ type: 'text', text }],
          metadata: {
            version: 1,
            sender: { type: 'agent', id: bot.sessionId, displayName: bot.title },
            source: 'agent.thread',
            sourceSessionId: bot.sessionId,
            sentAt: now.toISOString(),
          },
        },
      ],
    },
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now, offset },
  )
  const write = writes[0]!.updateOne.update

  // Insert only. A concurrent writer on another replica can never have its index overwritten.
  await agentMessages().insertOne({ ...write.$setOnInsert, ...write.$set }, { session })
  const updated = await agentConversations().updateOne(
    {
      ...scope,
      teamId,
      chiefPrivate: true,
      chiefDestination: true,
      generalAccess: 'none',
      agentSessionIds: [bot.sessionId],
      kind: 'channel',
      archivedAt: { $exists: false },
      group: { $ne: true },
      external: { $exists: false },
      participantIds: { $not: { $elemMatch: { $ne: userId } } },
    },
    {
      $inc: { activitySeq: 1, messageCount: 1 },
      $set: {
        lastActiveAt: now,
        transcriptUpdatedAt: now,
        ...(offset === 0 ? { firstMessage: text.slice(0, 500) } : {}),
      },
    },
    { session },
  )

  if (!updated.matchedCount) throw new Error('Private destination changed during delivery')
}
