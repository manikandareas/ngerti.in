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
import { listChannelAgents } from '@/lib/agent/db/channel-agents'
import {
  addChannelAgent,
  isChannel,
  listChannelMentions,
  ownsChannelAgent,
  removeChannelAgent,
} from '@/lib/agent/db/channels'
import { addConversationParticipants } from '@/lib/agent/db/participants'
import {
  channelFileScope,
  channelUploadPart,
  resolveChannelFiles,
} from '@/lib/agent/channel-attachments'
import { downloadFile } from '@/lib/file-transfer/download'
import { downloadZip } from '@/lib/file-transfer/download-zip'
import { withPresence } from '@/lib/agent/channel-agent-presence'
import { channelFacesField } from '@/lib/agent/channel-faces'
import { postChannelMessage, wakeChannelAgents } from '@/lib/agent/channel-chat'
import { replyQuote } from '@/lib/agent/channel-reply'
import { resolveWorkReferences } from '@/lib/agent/work-references'
import { resolveMentions } from '@/lib/agent/mentions'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'

import { buildConversationOwnerMap } from './conversation-view'
import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

import type { AgentConversation } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

// A channel is a conversation that runs no agent: a channel where people and
// agents talk. Its people are the conversation's participants, managed by the
// participants routes; this router adds the agents and the messages.
export const channelRoutes = new Hono<{ Variables: AuthVariables }>()

const MAX_TITLE_LENGTH = 200
// A chat message, not a document.
const MAX_MESSAGE_LENGTH = 20_000

type Body = Record<string, unknown>

async function readBody(c: Context): Promise<Body> {
  return (await c.req.json().catch(() => ({}))) as Body
}

async function requireTeam(c: Context<{ Variables: AuthVariables }>, body: Body = {}) {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

  return teamId
}

function requireText(value: unknown, name: string, max: number): string {
  const text = typeof value === 'string' ? value.trim() : ''

  if (!text || text.length > max)
    throw new AppError(400, 'invalid_request', `${name} must be 1 to ${String(max)} characters`)

  return text
}

function channelOrNotFound(conversation: AgentConversation | null): AgentConversation {
  if (!conversation || !isChannel(conversation))
    throw new AppError(404, 'not_found', 'Channel not found')

  return conversation
}

async function agentsResponse(channel: AgentConversation | null) {
  const found = channelOrNotFound(channel)

  return { agents: await withPresence(found.teamId, await listChannelAgents(found)) }
}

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
channelRoutes.post('/conversations/:sessionId/agents/:agentSessionId/wake', async (c) => {
  const teamId = await requireTeam(c)
  const channel = channelOrNotFound(
    await assertConversationSendable(c.req.param('sessionId'), c.get('userId'), teamId),
  )
  const agentSessionId = c.req.param('agentSessionId')

  if (!channel.agentSessionIds?.includes(agentSessionId))
    throw new AppError(404, 'not_found', 'This agent is not in the channel')
  // A person's wake, as their post would be, but for this agent alone.
  await wakeChannelAgents({ ...channel, teamId, agentSessionIds: [agentSessionId] }, undefined)

  return c.body(null, 204)
})

// A file posted here, for anyone who can read the chat.
channelRoutes.get('/conversations/:sessionId/attachments/:groupId', async (c) => {
  const teamId = await requireTeam(c)
  const channel = channelOrNotFound(
    await getReadableConversation(c.req.param('sessionId'), c.get('userId'), teamId),
  )

  const groupId = c.req.param('groupId')
  const bytes = c.req.header('x-atlas-file-bytes')

  if (bytes === 'zip')
    return downloadZip(await channelFileScope(channel, groupId), groupId, c.req.raw)
  if (bytes === '1')
    return downloadFile(await channelFileScope(channel, groupId), groupId, c.req.raw)

  return c.json(await resolveChannelFiles(channel, groupId))
})

// Record the message with its addressee before the selected Bot wakes.
channelRoutes.post('/conversations/:sessionId/channel-messages', async (c) => {
  const userId = c.get('userId')
  const body = await readBody(c)
  const teamId = await requireTeam(c, body)
  const channel = channelOrNotFound(
    await assertConversationSendable(c.req.param('sessionId'), userId, teamId),
  )

  if (channel.chiefDestination && channel.agentSessionIds?.[0]) {
    const bot = await getConversationBySessionId(channel.agentSessionIds[0])

    if (bot?.botOnboarding === 'pending' && !bot.runtimeId)
      throw new AppError(
        409,
        'runtime_required',
        'Choose a runtime to chat. Private updates can already arrive here.',
      )
  }
  // A file may go without words, as in any chat.
  const upload =
    typeof body.upload === 'string' && body.upload
      ? await channelUploadPart(teamId, userId, body.upload)
      : undefined
  const text =
    upload && !(typeof body.text === 'string' && body.text.trim())
      ? ''
      : requireText(body.text, 'text', MAX_MESSAGE_LENGTH)
  // A client id makes a resend the same message; the transcript skips ids it has.

  if (typeof body.id === 'string' && body.id.startsWith('briefing-'))
    throw new AppError(400, 'invalid_request', 'This message ID is reserved.')
  const id = typeof body.id === 'string' && body.id.length <= 100 ? body.id : randomUUID()
  const [metadata, mentions, references] = await Promise.all([
    createMessageMetadata(
      userId,
      'ngertiin',
      c.req.header('X-Ngertiin-Device-Id')?.trim() || undefined,
    ),
    resolveMentions(teamId, body.mentions, userId),
    resolveWorkReferences(teamId, userId, text, channel.agentSessionIds ?? []),
  ])

  if (references.length) metadata.references = references
  if (mentions.length > 0) metadata.mentions = mentions
  // A reply quotes what it answers, as the server read it; an unknown id is no reply.
  const replyTo = await replyQuote(channel, body.replyTo)

  if (replyTo) metadata.replyTo = replyTo
  await postChannelMessage(channel, { id, text, metadata, files: upload ? [upload] : [] })
  // Speaking in a channel is joining it, as it is anywhere else.
  if (userId !== channel.userId) await addConversationParticipants(channel.sessionId, [userId])

  return c.json({ id }, 201)
})
