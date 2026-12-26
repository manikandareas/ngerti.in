// Per-agent channel positions. A wake delivers text, channel_read also fetches files.
import { agentConversations } from './shared'

/** Moves the agent's place in a channel forward to `index`. */
export async function markChannelRead(channelId: string, agentSessionId: string, index: number) {
  await agentConversations().updateOne(
    { sessionId: channelId },
    // Two reads at once must not move the place back.
    { $max: { [`agentReadIndex.${agentSessionId}`]: index } },
  )
}

/** Record both positions together and return the rollback for a failed turn. */
export async function markChannelNotice(
  channelId: string,
  agentSessionId: string,
  readThrough: number,
  notifiedThrough: number,
) {
  const read = `agentReadIndex.${agentSessionId}`
  const notified = `agentNotifiedIndex.${agentSessionId}`
  const before = await agentConversations().findOneAndUpdate(
    { sessionId: channelId },
    { $max: { [read]: readThrough, [notified]: notifiedThrough } },
    { returnDocument: 'before', projection: { [read]: 1, [notified]: 1 } },
  )

  return async () => {
    if (!before) return
    const previousNotice = before.agentNotifiedIndex?.[agentSessionId]
    const previousRead = before.agentReadIndex?.[agentSessionId]

    if (previousNotice !== undefined && previousNotice >= notifiedThrough) return
    const guard = { sessionId: channelId, [notified]: notifiedThrough }

    // Keep an explicit channel_read that moved on in the meantime. A newer
    // notice owns both positions, even when it left an older file unread.
    if (previousRead === undefined || previousRead < readThrough)
      await agentConversations().updateOne(
        { ...guard, [read]: readThrough },
        previousRead === undefined
          ? { $unset: { [read]: '' } }
          : { $set: { [read]: previousRead } },
      )
    await agentConversations().updateOne(
      guard,
      previousNotice === undefined
        ? { $unset: { [notified]: '' } }
        : { $set: { [notified]: previousNotice } },
    )
  }
}
