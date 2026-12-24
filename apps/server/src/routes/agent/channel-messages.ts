import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { getConversationBySessionId, getReadableConversation } from '@/lib/agent/db'
import { addConversationParticipants } from '@/lib/agent/db/participants'
import {
  channelFileScope,
  channelUploadPart,
  resolveChannelFiles,
} from '@/lib/agent/channel-attachments'
import { downloadFile } from '@/lib/file-transfer/download'
import { downloadZip } from '@/lib/file-transfer/download-zip'
import { postChannelMessage, wakeChannelAgents } from '@/lib/agent/channel-chat'
import { replyQuote } from '@/lib/agent/channel-reply'
import { resolveWorkReferences } from '@/lib/agent/work-references'
import { resolveMentions } from '@/lib/agent/mentions'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'
import { assertConversationSendable } from './team-scope'
import type { AuthVariables } from '@/middleware/auth'

import {
  requireTeam,
  channelOrNotFound,
  readBody,
  requireText,
  MAX_MESSAGE_LENGTH,
} from './channel-route-helpers'

export function registerChannelMessages(channelRoutes: Hono<{ Variables: AuthVariables }>) {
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

    if (bytes === 'zip' || bytes === '1') {
      const scope = { ...await channelFileScope(channel, groupId), viewerId: c.get('userId'), channelId: channel.sessionId }

      return bytes === 'zip' ? downloadZip(scope, groupId, c.req.raw) : downloadFile(scope, groupId, c.req.raw)
    }

    return c.json(await resolveChannelFiles(channel, groupId, c.get('userId')))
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
}
