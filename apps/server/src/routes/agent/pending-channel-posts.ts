import { isPrivateDestination } from '@/lib/agent/chief-store'
import { cloudTransaction } from '@/lib/billing/storage'
import { operations, parked, waiting } from '@/lib/cloud-compute/store'
import { currentMember } from '@/lib/entitlements/scope'
import { isCloud } from '@/lib/instance/cloud'

import { serializeMessageDoc } from './errors'

import type { AgentConversation } from '@/lib/agent/db/shared'

// Keep queued messages outside the transcript cursor and its hashes. Only
// the author in this private DM sees them, never a shared viewer or a Bot.
export async function pendingChannelPosts(
  channel: AgentConversation,
  ownerId: string,
  signedIn: boolean,
  omit: boolean,
) {
  const { teamId, sessionId: channelId } = channel
  const targetId = channel.agentSessionIds?.at(0)

  if (
    !isCloud() ||
    !signedIn ||
    !teamId ||
    !targetId ||
    channel.kind !== 'channel' ||
    channel.group ||
    channel.external ||
    !isPrivateDestination(channel, { teamId, ownerId }, targetId)
  )
    return {}

  return cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const scope = { teamId, userId: ownerId }
    const rows = await operations()
      .find(
        {
          ...scope,
          targetId,
          channelId,
          source: 'chat',
          state: { $in: [...waiting, 'reconciling'] },
        },
        opts,
      )
      .sort({ createdAt: 1, _id: 1 })
      .limit(25)
      .toArray()

    if (!rows.length) return {}
    const { seat } = await currentMember(tx, scope)
    const own = rows.filter((row) => row.joinedAt.getTime() === seat.joinedAt.getTime())
    const pendingPostIds = own.map((row) => row._id)

    if (omit) return { pendingPostIds }
    const messages = await parked()
      .find({ ...seat, targetId, _id: { $in: pendingPostIds } }, opts)
      .toArray()
    const pendingPosts = own.flatMap((row) => {
      const item = messages.find((m) => m._id === row._id)
      const post = item?.post

      if (!post || post.id !== row.messageId || item.message.actorUserId !== ownerId) return []

      return [
        serializeMessageDoc({
          messageId: post.id,
          role: 'user',
          metadata: post.metadata,
          createdAt: row.createdAt,
          parts: [...(post.text ? [{ type: 'text', text: post.text }] : []), ...(post.files ?? [])],
        }),
      ]
    })

    return { pendingPostIds, pendingPosts }
  })
}
