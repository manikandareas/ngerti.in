import { AppError } from '@/lib/errors'

import { mapInBatches } from '../bounded-batches'
import { resolveConversationAccessList } from '../devices/conversation-computer'
import { parseMessageMetadata } from '../message-metadata'
import { fenceUntrusted } from '../untrusted-content'

import { canReply, readableConversationScope } from './access'
import { chatName } from './archive'
import { assertBot } from './bot-membership'
import { fromOwner, readNote } from './channel-notes'
import { markChannelRead } from './channel-cursor'
import { agentConversations, agentMessages } from './shared'

import type { AgentConversation } from './shared'

export { chatName }

/** A channel holds people and Bot sessions; it runs no agent of its own. */
export type ChannelFields = {
  /** Absent is an ordinary agent conversation. */
  kind?: 'channel'
  /**
   * A Slack channel's hidden record (#3702): the Bots talk in Slack, and no
   * person ever sees it in Ngertiin, so no listing returns it.
   */
  external?: 'slack'
  /** Started as a group chat: never a Bot's 1:1 chat, even with only one Bot in it. */
  group?: true
  agentSessionIds?: string[]
  /** An ordinary member selected as the group's lead; never an access grant. */
  leadAgentSessionId?: string
  /** The index of the last channel message each agent has read, by session id. */
  agentReadIndex?: Record<string, number>
  /** The last post shown in a wake, even when channel_read still owes the agent a file. */
  agentNotifiedIndex?: Record<string, number>
  /** Each other member's read marker, by user id, like the owner's `readSeq`. */
  memberReadSeq?: Record<string, number>
  /** Turns agents have woken each other for since the last person spoke. */
  agentTurns?: number
  /** On an agent: the channels it posted in this turn, woken once when the turn ends. */
  channelWakes?: string[]
  /** People @mentioned here, or invited `by` someone, who have not posted since: their entry. */
  mentions?: Record<string, { messageId: string; at: Date; by?: { id: string; name: string } }>
  /**
   * On a Task: the live call it is in, whose speech and chat arrive as its messages. Kept once
   * the call ends, with `endedAt`, so it still counts toward the team's meeting budget.
   */
  meeting?: { botId: string; botName: string; url: string; endedAt?: Date }
}

/** The sender id a channel notice carries, which also picks its instructions. */
export const CHANNEL_SENDER_PREFIX = 'channel:'

export function isChannel(conversation: ChannelFields | null | undefined): boolean {
  return conversation?.kind === 'channel'
}

/** A channel has no agent of its own, so no turn ever runs in one. */
export function assertNotChannel(conversation: ChannelFields | null | undefined) {
  if (isChannel(conversation))
    throw new AppError(409, 'channel_conversation', 'A channel has no agent of its own to run')
}

/** Adding a session leaves it as it was, and only a Bot is added. */
export async function addChannelAgent(
  channelId: string,
  agentSessionId: string,
): Promise<AgentConversation | null> {
  await assertBot(agentSessionId)

  return agentConversations().findOneAndUpdate(
    { sessionId: channelId, kind: 'channel', chiefPrivate: { $ne: true } },
    { $addToSet: { agentSessionIds: agentSessionId } },
    { returnDocument: 'after' },
  )
}

/** Only a Bot's owner can bring it into a channel of this team. */
export async function ownsChannelAgent(agentSessionId: string, userId: string, teamId: string) {
  const agent = await agentConversations().findOne({ sessionId: agentSessionId })

  if (!agent || agent.teamId !== teamId || isChannel(agent))
    throw new AppError(404, 'not_found', 'Agent conversation not found')

  return agent.userId === userId
}

export async function removeChannelAgent(
  channelId: string,
  agentSessionId: string,
): Promise<AgentConversation | null> {
  await agentConversations().updateOne(
    { sessionId: channelId, kind: 'channel', leadAgentSessionId: agentSessionId },
    { $unset: { leadAgentSessionId: '' } },
  )

  return await agentConversations().findOneAndUpdate(
    { sessionId: channelId, kind: 'channel', chiefPrivate: { $ne: true } },
    { $pull: { agentSessionIds: agentSessionId } },
    { returnDocument: 'after' },
  )
}

/** A stored chat post's words. */
export function postText(parts: readonly unknown[] | undefined): string {
  return (parts ?? [])
    .flatMap((part) => {
      const { type, text } = part as { type?: unknown; text?: unknown }

      return type === 'text' && typeof text === 'string' ? [text] : []
    })
    .join('\n')
}

/** The upload groups a stored chat post carries. */
function channelUploadIds(parts: readonly unknown[] | undefined): string[] {
  return (parts ?? []).flatMap((part) => {
    const { type, groupId } = part as { type?: unknown; groupId?: unknown }

    return (type === 'transfer-upload' || type === 'transfer-download') &&
      typeof groupId === 'string'
      ? [groupId]
      : []
  })
}

// A turn's worth of reading. An agent new to the channel starts at its latest page.
const READ_PAGE = 50

// A wake skips posts already shown. On delivery its caller records the last
// post shown and advances channel_read only to `upTo`, before any pending files.
export async function readChannelMessages(
  channel: Pick<
    AgentConversation,
    | 'sessionId'
    | 'userId'
    | 'messageCount'
    | 'group'
    | 'external'
    | 'agentReadIndex'
    | 'agentNotifiedIndex'
    | 'agentSessionIds'
    | 'instructions'
    | 'leadAgentSessionId'
    | 'chiefDestination'
    | 'chiefPrivate'
    | 'teamId'
  >,
  agentSessionId: string,
  /** The reading agent's owner, whose posts carry `fromOwner`. */
  ownerId: string,
  peek = false,
  privateWake = false,
) {
  if (
    channel.chiefPrivate &&
    (channel.userId !== ownerId ||
      channel.agentSessionIds?.length !== 1 ||
      channel.agentSessionIds[0] !== agentSessionId)
  )
    throw new AppError(404, 'not_found', 'Channel not found')
  const read =
    channel.agentReadIndex?.[agentSessionId] ?? Math.max(-1, channel.messageCount - READ_PAGE - 1)
  const after = peek ? Math.max(read, channel.agentNotifiedIndex?.[agentSessionId] ?? read) : read
  const docs = await agentMessages()
    .find({
      sessionId: channel.sessionId,
      userId: channel.userId,
      index: { $gt: after },
      // The same recorded recipient owns live, queued and reconnect delivery.
      // An explicit channel_read can still retrieve the rest of the group context.
      ...(peek && channel.group && !channel.external
        ? { 'metadata.replyAgentId': agentSessionId }
        : {}),
      // Its own posts are not news to it, and must not push others' off the page.
      'metadata.sender.id': { $ne: agentSessionId },
      // Nor is an answer to a question card: the agent that asked was given it as it was given.
      'metadata.requestId': { $exists: false },
    })
    .sort({ index: 1 })
    .limit(READ_PAGE + 1)
    .toArray()
  const page = docs.slice(0, READ_PAGE)
  let upTo = page.at(-1)?.index

  if (peek && page.length > 0) {
    // A later text-only wake must not jump over a file held by an earlier wake.
    const held = after > read ? 0 : page.findIndex((doc) => channelUploadIds(doc.parts).length > 0)

    if (held >= 0) upTo = page[held - 1]?.index ?? read
  }
  if (!peek && upTo !== undefined) await markChannelRead(channel.sessionId, agentSessionId, upTo)

  return {
    messages: page.map((doc) => {
      const metadata = parseMessageMetadata(doc.metadata)
      const uploads = channelUploadIds(doc.parts)

      return {
        index: doc.index,
        sender: metadata
          ? {
              type: metadata.sender.type,
              id: metadata.sender.id,
              name: metadata.sender.displayName,
              ...(fromOwner(metadata, ownerId) ? { fromOwner: true } : {}),
            }
          : null,
        sentAt: metadata?.sentAt ?? null,
        ...(fromOwner(metadata, ownerId) && metadata?.references?.length
          ? { references: metadata.references } : {}),
        // Only the wake path needs private owner post identities. Never serialize routing guidance.
        ...(peek && (channel.chiefDestination || privateWake) && fromOwner(metadata, ownerId)
          ? { ownerPostId: doc.messageId }
          : {}),
        // Members' words, fenced so nothing in them can pose as an instruction.
        text: fenceUntrusted('channel-message', postText(doc.parts), '').trimEnd(),
        // The earlier post it answers, fenced the same way.
        ...(metadata?.replyTo && !metadata.replyTo.id?.startsWith('briefing-')
          ? {
              replyTo: fenceUntrusted(
                'channel-message',
                `${metadata.replyTo.authorName}: ${metadata.replyTo.text}`,
                '',
              ).trimEnd(),
            }
          : {}),
        // Files posted with it, placed on the reader's runtime by channel_read.
        ...(uploads.length > 0 ? { uploads } : {}),
      }
    }),
    upTo,
    more: docs.length > READ_PAGE,
    ...(channel.instructions
      ? { sharedInstructions: fenceUntrusted('channel-setup', channel.instructions, '') }
      : {}),
    ...(channel.leadAgentSessionId && channel.agentSessionIds?.includes(channel.leadAgentSessionId)
      ? { leadAgentSessionId: channel.leadAgentSessionId }
      : {}),
    note: readNote(channel),
  }
}

/**
 * Where the viewer was @mentioned or invited and has not posted since, the newest first.
 * Not where they cannot reply now: they could never post to clear it.
 */
export async function listChannelMentions(teamId: string, viewerId: string) {
  const mentioning = agentConversations()
    .find(
      readableConversationScope({ [`mentions.${viewerId}`]: { $exists: true } }, viewerId, teamId),
    )
    .batchSize(32)
  const found = await mapInBatches(mentioning, 32, async (batch) => {
    const access = await resolveConversationAccessList(batch, viewerId)
    const channels = batch.filter((_, index) => canReply(access[index] ?? null))
    const found = await Promise.all(
      channels.map(async (channel) => {
        const mention = channel.mentions?.[viewerId]
        const message =
          mention &&
          !mention.by &&
          (await agentMessages().findOne({
            sessionId: channel.sessionId,
            userId: channel.userId,
            messageId: mention.messageId,
          }))

        if (!mention || (!message && !mention.by)) return []
        const metadata = message && parseMessageMetadata(message.metadata)

        return [
          {
            channelId: channel.sessionId,
            kind: isChannel(channel) ? 'channel' : 'agent',
            title: chatName(channel),
            messageId: mention.messageId,
            at: mention.at.toISOString(),
            invited: Boolean(mention.by),
            sender: mention.by
              ? { type: 'user', ...mention.by }
              : metadata
                ? {
                    type: metadata.sender.type,
                    id: metadata.sender.id,
                    name: metadata.sender.displayName,
                  }
                : null,
            text: message ? postText(message.parts) : '',
          },
        ]
      }),
    )

    return found.flat()
  })

  return found.sort((a, b) => b.at.localeCompare(a.at))
}
