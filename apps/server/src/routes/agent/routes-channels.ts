import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { z } from 'zod'
import { mapInBatches } from '@/lib/agent/bounded-batches'
import {
  agentConversations,
  getConversationBySessionId,
  getReadableConversation,
  upsertConversationShell,
} from '@/lib/agent/db'
import {
  addChannelAgent,
  isChannel,
  listChannelMentions,
  ownsChannelAgent,
  removeChannelAgent,
} from '@/lib/agent/db/channels'
import { channelFacesField } from '@/lib/agent/channel-faces'
import { AppError } from '@/lib/errors'
import { buildConversationOwnerMap } from './conversation-view'
import { assertConversationSendable } from './team-scope'
import type { AuthVariables } from '@/middleware/auth'

import {
  readBody,
  requireTeam,
  MAX_TITLE_LENGTH,
  agentsResponse,
  channelOrNotFound,
} from './channel-route-helpers'
import { registerChannelPermissions } from './channel-permissions'
import { registerChannelMessages } from './channel-messages'
import { registerPermissions } from './permissions'

// A channel is a conversation that runs no agent: a channel where people and
// agents talk. Its people are the conversation's participants, managed by the
// participants routes; this router adds the agents and the messages.
export const channelRoutes = new Hono<{ Variables: AuthVariables }>()

channelRoutes.post('/channels', async (c) => {
  const body = await readBody(c)
  const teamId = await requireTeam(c, body)
  // A chat may go unnamed: each member then sees it called by the others in it.
  const title = typeof body.title === 'string' ? body.title.trim() : ''

  if (title.length > MAX_TITLE_LENGTH)
    throw new AppError(
      400,
      'invalid_request',
      `title must be at most ${String(MAX_TITLE_LENGTH)} characters`,
    )
  const sessionId = randomUUID()

  await upsertConversationShell({
    sessionId,
    userId: c.get('userId'),
    teamId,
    title,
    firstMessage: '',
    kind: 'channel',
  })
  if (body.group === true)
    await agentConversations().updateOne({ sessionId }, { $set: { group: true } })

  return c.json({ sessionId }, 201)
})

// The Inbox's channel entries: posts that @mention the viewer, until they reply there.
channelRoutes.get('/channels/mentions', async (c) => {
  const teamId = await requireTeam(c)
  const viewerId = c.get('userId')
  const mentions = await listChannelMentions(teamId, viewerId)
  const unnamed = mentions.filter((mention) => mention.kind === 'channel' && !mention.title)

  if (unnamed.length === 0) return c.json({ mentions })
  // An unnamed chat is called by everyone but the viewer, as in the chat list.
  const people = await buildConversationOwnerMap(teamId, [])
  const titles = new Map(
    await mapInBatches(unnamed, 32, (batch) =>
      Promise.all(
        batch.map(async (mention) => {
          const channel = await getConversationBySessionId(mention.channelId)
          const named = channel ? await channelFacesField(channel, viewerId, people) : {}

          return [mention.channelId, named.title ?? ''] as const
        }),
      ),
    ),
  )

  return c.json({
    mentions: mentions.map((mention) => ({
      ...mention,
      title: titles.get(mention.channelId) ?? mention.title,
    })),
  })
})

channelRoutes.get('/conversations/:sessionId/agents', async (c) => {
  const teamId = await requireTeam(c)

  return c.json(
    await agentsResponse(
      await getReadableConversation(c.req.param('sessionId'), c.get('userId'), teamId),
    ),
  )
})

// Only an open owner DM may prime its already-online computer transport.
// Never open a native session, dispatch work or select a different account here.
channelRoutes.post('/conversations/:sessionId/channel-prepare', async (c) => {
  if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'Sign in to prepare a chat.')
  const teamId = await requireTeam(c)
  const ownerId = c.get('userId')
  const channel = channelOrNotFound(
    await getReadableConversation(c.req.param('sessionId'), ownerId, teamId),
  )
  const botId = channel.agentSessionIds?.[0]
  const { isPrivateDestination } = await import('@/lib/agent/chief-store')

  if (botId && isPrivateDestination(channel, { ownerId, teamId }, botId)) {
    const { prepareBotConnection } = await import('@/lib/claude-code-preview/bot-connection')

    void prepareBotConnection(teamId, ownerId, botId).catch(() => {
      // The next send checks availability and reports any connection failure.
    })
  }

  return c.body(null, 204)
})

// Only the channel owner can select an existing member as its lead.
channelRoutes.patch('/conversations/:sessionId/lead', async (c) => {
  if (!c.get('sessionId'))
    throw new AppError(403, 'forbidden', 'Only a signed-in person can appoint a group lead')
  const body = z
    .object({ leadAgentSessionId: z.string().min(1).max(128).nullable() })
    .strict()
    .safeParse(await readBody(c))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid group lead')
  const teamId = await requireTeam(c)
  const id = c.req.param('sessionId')
  const channel = channelOrNotFound(await getReadableConversation(id, c.get('userId'), teamId))
  const lead = body.data.leadAgentSessionId

  if (!channel.group || channel.userId !== c.get('userId'))
    throw new AppError(403, 'forbidden', 'Only the group owner can change its lead')
  if (lead) {
    const member = await getConversationBySessionId(lead)

    if (!member?.avatar || member.teamId !== teamId || member.archivedAt || isChannel(member))
      throw new AppError(400, 'invalid_request', 'The lead must be an active Bot')
  }
  if (lead && !channel.agentSessionIds?.includes(lead))
    throw new AppError(400, 'invalid_request', 'The lead must be a group member')
  const result = await agentConversations().updateOne(
    {
      sessionId: id,
      teamId,
      userId: c.get('userId'),
      group: true,
      ...(lead ? { agentSessionIds: lead } : {}),
    },
    lead
      ? { $set: { leadAgentSessionId: lead, lastActiveAt: new Date() } }
      : { $unset: { leadAgentSessionId: '' }, $set: { lastActiveAt: new Date() } },
  )

  if (!result.matchedCount) throw new AppError(409, 'conflict', 'The group membership changed')

  return c.json({ leadAgentSessionId: lead })
})

// Adding an agent is its owner's word that everyone here may talk to it, so
// only its owner can, from inside the channel. Approvals stay with the owner.
channelRoutes.post('/conversations/:sessionId/agents', async (c) => {
  const userId = c.get('userId')
  const body = await readBody(c)
  const teamId = await requireTeam(c, body)
  const channelId = c.req.param('sessionId')

  channelOrNotFound(await assertConversationSendable(channelId, userId, teamId))
  const agentSessionId = body.sessionId

  if (typeof agentSessionId !== 'string' || !agentSessionId)
    throw new AppError(400, 'invalid_request', 'sessionId must name the agent’s conversation')
  if (!(await ownsChannelAgent(agentSessionId, userId, teamId)))
    throw new AppError(403, 'forbidden', 'Only its owner can add this agent')

  return c.json(await agentsResponse(await addChannelAgent(channelId, agentSessionId)))
})

// Either side may end it: the channel's owner, or the agent's owner, even when
// they cannot read the channel it was brought into.
channelRoutes.delete('/conversations/:sessionId/agents/:agentSessionId', async (c) => {
  const userId = c.get('userId')
  const teamId = await requireTeam(c)
  const channelId = c.req.param('sessionId')
  const agentSessionId = c.req.param('agentSessionId')
  const found = await getConversationBySessionId(channelId)
  const channel = channelOrNotFound(found?.teamId === teamId ? found : null)

  if (channel.userId !== userId && !(await ownsChannelAgent(agentSessionId, userId, teamId)))
    throw new AppError(
      403,
      'forbidden',
      'Only the channel owner or the agent’s owner can remove it',
    )

  await removeChannelAgent(channelId, agentSessionId)

  // Nothing back: the agent's owner may not be allowed to see who else is here.
  return c.body(null, 204)
})

// Retry after an agent could not reply: it reads again what it has not read yet.
registerChannelMessages(channelRoutes)
registerChannelPermissions(channelRoutes)
registerPermissions(channelRoutes)
