import { getTeamMembership } from '@/lib/identity'

import { agentMessages, getConversationBySessionId } from './db'
import { CHANNEL_SENDER_PREFIX, isChannel } from './db/channels'
import { canReplyIn } from './devices/conversation-computer'

import type { MessageMetadata } from './message-metadata'

/** The channel owns the Goal; its attached Bot owns the runtime session. */
export async function goalGroupForBot(teamId: string, groupId: string, botId: string) {
  const group = await getConversationBySessionId(groupId)

  return group &&
    isChannel(group) &&
    group.group &&
    !group.external &&
    !group.archivedAt &&
    group.teamId === teamId &&
    group.agentSessionIds?.includes(botId)
    ? group
    : null
}

export async function groupGoalSource(
  teamId: string,
  botId: string,
  notice: MessageMetadata | undefined,
) {
  return channelGoalSource(teamId, botId, notice)
}

/** The owner speaks to a Bot through its private one-Bot channel. */
export async function directGoalSource(
  teamId: string,
  botId: string,
  ownerId: string,
  notice: MessageMetadata | undefined,
) {
  return (await channelGoalSource(teamId, botId, notice, ownerId))?.messageId ?? null
}

async function channelGoalSource(
  teamId: string,
  botId: string,
  notice: MessageMetadata | undefined,
  directOwnerId?: string,
) {
  if (
    notice?.source !== 'agent.resource' ||
    notice.sender.type !== 'system' ||
    !notice.sender.id.startsWith(CHANNEL_SENDER_PREFIX) ||
    notice.channelPost?.sender.type !== 'user'
  )
    return null

  const channelId = notice.sender.id.slice(CHANNEL_SENDER_PREFIX.length)
  const group = directOwnerId === undefined
    ? await goalGroupForBot(teamId, channelId, botId)
    : await getConversationBySessionId(channelId)

  if (!group) return null
  if (directOwnerId !== undefined && (
    !isChannel(group) || group.group || group.external || group.archivedAt ||
    group.teamId !== teamId || group.userId !== directOwnerId ||
    group.agentSessionIds?.length !== 1 || group.agentSessionIds[0] !== botId ||
    notice.channelPost.sender.id !== directOwnerId
  )) return null
  const post = await agentMessages().findOne(
    {
      sessionId: group.sessionId,
      userId: group.userId,
      messageId: notice.channelPost.id,
      role: 'user',
      'metadata.source': 'ngertiin',
      'metadata.sender.type': 'user',
      'metadata.sender.id': notice.channelPost.sender.id,
      'metadata.cliTokenId': { $exists: false },
      'metadata.requestId': { $exists: false },
    },
    { projection: { messageId: 1 } },
  )
  const authorId = notice.channelPost.sender.id

  if (!post || !(await getTeamMembership(authorId, teamId)) || !(await canReplyIn(group, authorId)))
    return null

  return { group, messageId: post.messageId }
}
