import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { canReply, conversationAccess } from './db/access'
import { markChannelNotice } from './db/channel-cursor'
import { newestPost } from './channel-newest-post'
import { CHANNEL_SENDER_PREFIX, readChannelMessages } from './db/channels'
import { agentConversations } from './db/shared'
import {
  listPendingUserMessages,
  requeuePendingAtHead,
  takePendingUserMessages,
} from './pending-queue'
import { sessionReleased } from './session-released'

import type { AgentConversation } from './db'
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

/**
 * Steers the agent's running turn with the notice and the posts it has not
 * read, through the composer's steer. Only a turn its owner runs takes it, as
 * the composer lets only a turn's actor steer. False when there is no such
 * turn or the runtime cannot take it: the notice then queues.
 */
export async function steerRunningTurn(
  agent: AgentConversation,
  channelId: string,
  metadata: MessageMetadata,
) {
  // Lazy so importing this does not pull in the runtime graph.
  const [{ addRunChannels, getActiveAgentRunForSession }, { steerConversationRuntime }] =
    await Promise.all([
      import('@/lib/agent/run-store'),
      import('@/lib/claude-code-preview/session-execution-state'),
    ])
  const active = await getActiveAgentRunForSession(agent.userId, agent.sessionId)

  if (
    !active ||
    active.deferredHeartbeat ||
    (active.actorUserId && active.actorUserId !== agent.userId)
  )
    return false
  // An owner post can authorize an assignment. Give it its own durable input binding.
  if (agent.chiefPrivate) return false
  if (agent.avatar) {
    const { runChannels } = await import('./run-admission')
    const channels = await runChannels({
      userId: agent.userId,
      sessionId: agent.sessionId,
      streamId: active.streamId,
    })

    if (channels.length !== 1 || channels[0] !== channelId) return false
  }
  const notice = { source: 'agent.resource', metadata, renderedText: channelNotice(channelId) }
  const { messages, markRead, channelActors } = await withChannelPosts(
    agent.sessionId,
    agent.userId,
    [notice],
    agent.teamId,
  )

  // A running turn's proxy was minted for its original actors. Queue a new principal.
  if (channelActors.some((id) => id !== agent.userId)) return false

  // Already read, during the very turn it would steer.
  if (!messages[0]) return true
  try {
    await steerConversationRuntime(
      agent,
      { text: messages[0].renderedText, userId: agent.userId, metadata: messages[0].metadata },
      randomUUID(),
    )
  } catch {
    return false
  }
  // The turn now answers this channel too, so the channel shows it typing.
  await addRunChannels(agent.userId, active.streamId, [channelId])
  await markRead()

  return true
}

/** How long a queued notice keeps trying to reach the turn it waits behind. */
export const QUEUED_NOTICE_STEER = { attempts: 15, delayMs: 2_000 }

/**
 * A person's post whose notice queued behind a turn that could not take a
 * steer yet (it was still starting) must not wait for that whole turn to end.
 * Like a waiting message the composer steers, the notice leaves the queue,
 * steers, and goes back to the front if the turn still refuses it. Once no turn
 * runs, the queue starts it as its own turn.
 */
export function steerQueuedNotice(
  agent: AgentConversation,
  channelId: string,
  metadata: MessageMetadata,
  noticeId: string,
) {
  // The notice stays queued, so a failure here only leaves it to the turn's end.
  retrySteer(agent, channelId, metadata, noticeId).catch((error: unknown) => {
    logError('agent.channel.steer_failed', error, {
      channel_id: channelId,
      session_id: agent.sessionId,
    })
  })
}

async function retrySteer(
  agent: AgentConversation,
  channelId: string,
  metadata: MessageMetadata,
  noticeId: string,
) {
  const { userId, sessionId } = agent

  for (let attempt = 0; attempt < QUEUED_NOTICE_STEER.attempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, QUEUED_NOTICE_STEER.delayMs))
    const waiting = (await listPendingUserMessages(userId, sessionId)).find(
      (message) => message.id === noticeId,
    )
    // A turn took it, or another attempt holds it.
    const [notice] = waiting ? await takePendingUserMessages(userId, sessionId, [waiting]) : []

    if (!notice) return
    if (await steerRunningTurn(agent, channelId, metadata)) return
    await requeuePendingAtHead(userId, sessionId, [notice])
    // The turn may have ended while the notice was off the queue.
    sessionReleased(userId, sessionId)
  }
}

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
    const page = await readChannelMessages(channel, agentSessionId, ownerId, true)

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

  return JSON.stringify(
    {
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
    },
    null,
    2,
  )
}
