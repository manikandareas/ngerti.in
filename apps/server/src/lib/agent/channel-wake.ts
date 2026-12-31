import { AppError } from '@/lib/errors'

import { isPrivateDestination } from './chief-store'
import { canReply, conversationAccess } from './db/access'
import { markChannelNotice } from './db/channel-cursor'
import { newestPost } from './channel-newest-post'
import { CHANNEL_SENDER_PREFIX, readChannelMessages } from './db/channels'
import { agentConversations } from './db/shared'
import { systemSender } from './message-metadata'

import type { MessageMetadata } from './message-metadata'

/** A channel's wake notice as queued: fixed per channel, so the queue keeps one. */
export const channelNotice = (channelId: string) =>
  `New messages in a Ngertiin channel (channelId ${channelId}).`

/** Who a channel's wake notice is from: the channel, never a person. */
export const channelNoticeSender = (
  teamId: string,
  channelId: string,
  displayName: string,
): MessageMetadata =>
  systemSender(
    `${CHANNEL_SENDER_PREFIX}${channelId}`,
    displayName,
    `/teams/${teamId}/agent/${channelId}`,
  )

/** The channel a message is the wake notice of, if it is one. */
export function channelIdOf(message: { source?: string; metadata?: MessageMetadata }) {
  const id = message.metadata?.sender?.id

  return message.source === 'agent.resource' && id?.startsWith(CHANNEL_SENDER_PREFIX)
    ? id.slice(CHANNEL_SENDER_PREFIX.length)
    : undefined
}

/**
 * Put newly delivered posts in the notice, once per channel. At handoff
 * `markRead` records what the agent saw, keeping files available to channel_read.
 * A refused or failed turn takes that back so the next turn gets the same posts.
 */
export async function withChannelPosts<
  M extends { source?: string; metadata?: MessageMetadata; renderedText: string },
>(agentSessionId: string, ownerId: string, messages: M[], teamId?: string) {
  const kept: M[] = []
  const ownerPostIds = new Set<string>()
  const workPostIndices: number[] = []
  const channelActors = new Set<string>()
  let privateChat = false
  let firstPostIndex: number | undefined
  const notices = new Map<string, { readThrough: number; notifiedThrough: number }>()

  for (const message of messages) {
    const channelId = channelIdOf(message)

    if (!channelId) {
      kept.push(message)
      continue
    }
    if (notices.has(channelId)) continue
    const channel = await agentConversations().findOne({ sessionId: channelId })

    if (
      !channel ||
      (teamId && channel.teamId !== teamId) ||
      !channel.agentSessionIds?.includes(agentSessionId)
    )
      throw new AppError(
        409,
        'chat_changed',
        'This chat is no longer available to the selected Bot.',
      )
    const privateWake = !!teamId && isPrivateDestination(channel, { teamId, ownerId }, agentSessionId)
    const page = await readChannelMessages(channel, agentSessionId, ownerId, true, privateWake)

    const last = page.messages.at(-1)

    if (!last || page.upTo === undefined) continue
    firstPostIndex ??= page.messages[0]?.index
    if (!channel.group && !channel.external) privateChat = true
    for (const post of page.messages) {
      if (post.ownerPostId) ownerPostIds.add(post.ownerPostId)
      if (channel.external) continue
      if (!post.sender)
        throw new AppError(409, 'chat_changed', 'The sender is no longer available.')
      if (post.sender.type === 'user') {
        if (!canReply(conversationAccess(channel, post.sender.id)))
          throw new AppError(403, 'chat_changed', 'The sender can no longer post to this chat.')
        if (post.sender.id === ownerId) workPostIndices.push(post.index)
        channelActors.add(post.sender.id)
      } else if (post.sender.type === 'agent') {
        const author = await agentConversations().findOne(
          {
            sessionId: post.sender.id,
            teamId: channel.teamId,
            kind: { $ne: 'channel' },
          },
          { projection: { userId: 1 } },
        )

        if (!author || !channel.agentSessionIds?.includes(post.sender.id))
          throw new AppError(409, 'chat_changed', 'This group changed. Review its members.')
        channelActors.add(author.userId)
      }
    }
    notices.set(channelId, { readThrough: page.upTo, notifiedThrough: last.index })
    const channelPost = message.metadata && (await newestPost(channel, page))

    kept.push({
      ...message,
      // What people see of it: the newest post, as the agent got it.
      ...(channelPost ? { metadata: { ...message.metadata!, channelPost } } : {}),
      // From the bare notice, so a requeued one does not carry its posts twice.
      renderedText: `${channelNotice(channelId)}\n\n${channelPage(page)}`,
    })
  }

  return {
    messages: kept,
    ownerPostIds: [...ownerPostIds],
    workPostIndices,
    channelActors: [...channelActors],
    privateChat,
    firstPostIndex,
    /** Marks the posts read; what it returns takes that back. */
    markRead: async () => {
      const undo: (() => Promise<void>)[] = []
      const rollback = async () => {
        for (const restore of undo) await restore()
      }

      try {
        for (const [channelId, { readThrough, notifiedThrough }] of notices)
          undo.push(
            await markChannelNotice(channelId, agentSessionId, readThrough, notifiedThrough),
          )
      } catch (error) {
        await rollback()
        throw error
      }

      return rollback
    },
  }
}

function channelPage(page: Awaited<ReturnType<typeof readChannelMessages>>): string {
  const files = page.messages.some((message) => message.uploads)

  return JSON.stringify({
      ...page,
      messages: page.messages.map(({ uploads, ownerPostId: _ownerPostId, ...message }) =>
        uploads ? { ...message, files: uploads.length } : message,
      ),
      note:
        page.note +
        (files
          ? ' Call channel_read to get the files posted with these messages on this runtime.'
          : '') +
        (page.more ? ' More was posted: call channel_read for the rest.' : ''),
    })
}
