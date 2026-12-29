import { randomUUID } from 'node:crypto'
import { logError } from '@/lib/observability'
import { agentMessages, appendConversationMessages, getConversationBySessionId } from './db'
import { groupRecipient } from './group-recipient'
import { noteReplyFailed } from './reply-failed'
import { replyQuote } from './channel-reply'
import { isChannel } from './db/channels'
import { bumpConversationActivity } from './db/read-state'
import { agentConversations } from './db/shared'
import { notePost } from './mentions'
import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'

import { notifyAgent } from './channel-notice'

type Post = { id: string; text: string; metadata: MessageMetadata; files?: object[] }

/**
 * Records a message, with its `files` parts. A person's post wakes the channel's
 * agents now; an agent's (`authorSessionId`) waits for its turn to end, so all
 * it said that turn wakes the others once. A resent id is stored and announced once.
 */
export async function postChannelMessage(
  channel: AgentConversation,
  post: Post,
  authorSessionId?: string,
  delivery: 'wake' | 'introduction' = 'wake',
): Promise<boolean> {
  const teamId = channel.teamId

  if (!teamId) return false
  if (
    await agentMessages().findOne(
      { sessionId: channel.sessionId, userId: channel.userId, messageId: post.id },
      { projection: { _id: 1 } },
    )
  )
    return false
  const group = channel.group && !channel.external
  const recipient = group && !authorSessionId ? await groupRecipient(channel, post) : undefined

  await appendConversationMessages({
    sessionId: channel.sessionId,
    userId: channel.userId,
    teamId,
    messages: [
      {
        id: post.id,
        role: 'user',
        parts: [...(post.text ? [{ type: 'text', text: post.text }] : []), ...(post.files ?? [])],
        metadata: recipient ? { ...post.metadata, replyAgentId: recipient } : post.metadata,
      },
    ],
  })
  await bumpConversationActivity(channel.sessionId, channel.userId)
  await notePost({ ...channel, teamId }, post, authorSessionId !== undefined)
  // The claimed introduction turn handles this message itself.
  if (delivery === 'introduction') return true
  if (authorSessionId && group) return true
  if (authorSessionId)
    await agentConversations().updateOne(
      { sessionId: authorSessionId },
      { $addToSet: { channelWakes: channel.sessionId } },
    )
  else {
    const recipients = group ? (recipient ? [recipient] : []) : channel.agentSessionIds

    await wakeChannelAgents({ ...channel, teamId, agentSessionIds: recipients }, undefined)
  }

  return true
}

/**
 * An agent's turn ended: each channel it posted in wakes its other agents once,
 * with everything it said, spending one turn per agent woken.
 */
export async function wakeAfterTurn(agentSessionId: string): Promise<void> {
  const agent = await agentConversations().findOneAndUpdate(
    { sessionId: agentSessionId, channelWakes: { $exists: true } },
    { $unset: { channelWakes: '' } },
    { returnDocument: 'before' },
  )

  for (const channelId of agent?.channelWakes ?? []) {
    const channel = await getConversationBySessionId(channelId)

    if (channel?.teamId && isChannel(channel) && (!channel.group || channel.external))
      await wakeChannelAgents({ ...channel, teamId: channel.teamId }, agentSessionId)
  }
}

export async function wakeChannelAgents(
  channel: AgentConversation & { teamId: string },
  authorSessionId: string | undefined,
): Promise<void> {
  const recipients = (channel.agentSessionIds ?? []).filter((id) => id !== authorSessionId)

  if (recipients.length === 0) return
  // A person speaking refills the budget; an agent spends it, one turn per agent woken.
  if (!authorSessionId)
    await agentConversations().updateOne(
      { sessionId: channel.sessionId },
      { $set: { agentTurns: 0 } },
    )
  await Promise.all(
    recipients.map((sessionId) =>
      notifyAgent(channel, sessionId, authorSessionId !== undefined).catch((error: unknown) => {
        logError('agent.channel.wake_failed', error, {
          channel_id: channel.sessionId,
          session_id: sessionId,
        })

        return noteReplyFailed(channel.sessionId, sessionId, error)
      }),
    ),
  )
}

/**
 * Posts in a channel in this agent's name. channel_post is the only way an agent
 * speaks there: a channel-woken turn's own text stays in its transcript.
 */
export async function postAsAgent(
  channelId: string,
  agent: Pick<AgentConversation, 'sessionId' | 'title' | 'agentRuntime'>,
  text: string,
  files: object[] = [],
  /** The index of the one post it answers, which it then quotes. */
  replyTo?: number | string,
  reservedId?: string,
): Promise<string | undefined> {
  const channel = await getConversationBySessionId(channelId)

  if (!channel || !isChannel(channel) || !channel.agentSessionIds?.includes(agent.sessionId)) return
  const quote = await replyQuote(channel, replyTo)
  // A Slack channel's people are in Slack: the post is a Slack message, or nothing.
  const id =
    channel.external === 'slack'
      ? await slackPost(channel, agent, text, files, quote)
      : reservedId ?? randomUUID()

  await postChannelMessage(
    channel,
    {
      id,
      text,
      metadata: {
        version: 1,
        sender: {
          type: 'agent',
          id: agent.sessionId,
          displayName: agent.title || 'Ngertiin agent',
          ...(agent.agentRuntime ? { agentRuntime: agent.agentRuntime } : {}),
        },
        source: 'agent.thread',
        sourceSessionId: agent.sessionId,
        sentAt: new Date().toISOString(),
        ...(quote ? { replyTo: quote } : {}),
      },
      files,
    },
    agent.sessionId,
  )

  return id
}

async function slackPost(
  channel: AgentConversation,
  agent: Pick<AgentConversation, 'title'>,
  text: string,
  files: object[],
  quote: MessageMetadata['replyTo'],
) {
  if (files.length > 0) throw new Error('Files cannot be posted to a Slack channel yet.')
  // Lazy so importing this does not pull in the Slack client.
  const { postToSlack } = await import('@/lib/slack/external-chat-post')

  return await postToSlack(channel, agent, text, quote)
}

export { CHANNEL_AGENT_TURN_BUDGET, notifyAgent } from './channel-notice'
