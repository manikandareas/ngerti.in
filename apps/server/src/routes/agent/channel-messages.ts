import { randomUUID } from 'node:crypto'

import {
  channelFileScope,
  channelUploadPart,
  resolveChannelFiles,
} from '@/lib/agent/channel-attachments'
import { postChannelMessage, wakeChannelAgents } from '@/lib/agent/channel-chat'
import { replyQuote } from '@/lib/agent/channel-reply'
import { getConversationBySessionId, getReadableConversation } from '@/lib/agent/db'
import { addConversationParticipants } from '@/lib/agent/db/participants'
import { resolveMentions } from '@/lib/agent/mentions'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { resolveWorkReferences } from '@/lib/agent/work-references'
import { queueManagedChannel } from '@/lib/cloud-compute/channels'
import { wakeReadyQueue } from '@/lib/cloud-compute/dispatch'
import { AppError } from '@/lib/errors'
import { downloadFile } from '@/lib/file-transfer/download'
import { downloadZip } from '@/lib/file-transfer/download-zip'
import { bindManagedChief } from '@/lib/managed-ai/first-chat'

import {
  requireTeam,
  channelOrNotFound,
  readBody,
  requireText,
  MAX_MESSAGE_LENGTH,
} from './channel-route-helpers'
import { assertConversationSendable } from './team-scope'

import type { AgentConversation } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

async function checkChiefSelection(
  channel: AgentConversation,
  selection: unknown,
  signedIn: boolean,
) {
  if (
    selection !== undefined &&
    (typeof selection !== 'string' ||
      !signedIn ||
      !channel.chiefDestination ||
      !channel.chiefPrivate)
  )
    throw new AppError(409, 'runtime_changed', 'Review the selected account.')
  if (channel.chiefDestination && channel.agentSessionIds?.[0]) {
    const bot = await getConversationBySessionId(channel.agentSessionIds[0])

    if (bot?.botOnboarding === 'pending' && !bot.runtimeId && !selection)
      throw new AppError(
        409,
        'runtime_required',
        'Choose a runtime to chat. Private updates can already arrive here.',
      )
  }
}

async function messageContent(body: Record<string, unknown>, teamId: string, userId: string) {
  // A file may go without words, as in any chat.
  const upload =
    typeof body.upload === 'string' && body.upload
      ? await channelUploadPart(teamId, userId, body.upload)
      : undefined
  const text =
    upload && !(typeof body.text === 'string' && body.text.trim())
      ? ''
      : requireText(body.text, 'text', MAX_MESSAGE_LENGTH)

  return { upload, text }
}

function clientMessageId(id: unknown) {
  // A client id makes a resend the same message; the transcript skips ids it has.

  if (typeof id === 'string' && id.startsWith('briefing-'))
    throw new AppError(400, 'invalid_request', 'This message ID is reserved.')

  return typeof id === 'string' && id.length <= 100 ? id : randomUUID()
}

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
      const scope = {
        ...(await channelFileScope(channel, groupId)),
        viewerId: c.get('userId'),
        channelId: channel.sessionId,
      }

      return bytes === 'zip'
        ? downloadZip(scope, groupId, c.req.raw)
        : downloadFile(scope, groupId, c.req.raw)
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

    const selection = body.managedSelectionId

    await checkChiefSelection(channel, selection, Boolean(c.get('sessionId')))
    const { upload, text } = await messageContent(body, teamId, userId)
    const id = clientMessageId(body.id)
    const deviceId = c.req.header('X-Ngertiin-Device-Id')?.trim()
    const [metadata, mentions, references] = await Promise.all([
      createMessageMetadata(userId, 'ngertiin', deviceId === '' ? undefined : deviceId),
      resolveMentions(teamId, body.mentions, userId),
      resolveWorkReferences(teamId, userId, text, channel.agentSessionIds ?? []),
    ])
    // Native compose keeps the chosen identity across renames and retries. This is a
    // precondition only: a client id never authorizes a recipient or a team reference.
    const expected = body.expectedReplyAgentId
    if (expected !== undefined) {
      const members = channel.agentSessionIds ?? []
      const addressed = references.filter((r) => r.kind === 'bot' && r.addressed)
      const matches =
        expected === null
          ? members.length === 0
          : typeof expected === 'string' &&
            (channel.group && !channel.external
              ? addressed.length === 1 && addressed[0]?.id === expected
              : members.length === 1 && members[0] === expected)
      if (!matches) throw new AppError(409, 'bot_unavailable', 'Choose a current Bot in this chat.')
    }

    let workPost: string | undefined

    if (body.workId !== undefined) {
      if (typeof body.workId !== 'string' || !/^[a-f0-9]{64}$/.test(body.workId) || !text.trim())
        throw new AppError(400, 'invalid_request', 'Write a message for the selected Task.')
      const { currentChatWork } = await import('@/lib/agent/work-chat')
      const { link, task, privateChat } = await currentChatWork(
        userId,
        teamId,
        channel.sessionId,
        body.workId,
      )

      if (!privateChat || !task.delegation?.flow || task.delegation.cancelledAt)
        throw new AppError(
          409,
          'work_unavailable',
          'This Task is unavailable. Keep or remove the reference.',
        )
      workPost = link.originMessageId
      references.unshift({ kind: 'flow', id: task.sessionId })
    }
    if (references.length) metadata.references = references
    if (mentions.length > 0) metadata.mentions = mentions
    // A reply quotes what it answers, as the server read it; an unknown id is no reply.
    const replyTo = await replyQuote(channel, workPost ?? body.replyTo)

    if (replyTo) metadata.replyTo = replyTo
    const post = { id, text, metadata, files: upload ? [upload] : [] }
    const queued = await queueManagedChannel({
      teamId,
      userId,
      channel,
      post,
      signedIn: Boolean(c.get('sessionId')),
      selectionId: typeof selection === 'string' ? selection : undefined,
      fingerprint: [
        text,
        body.upload,
        body.mentions,
        body.replyTo,
        ...(body.workId ? [body.workId] : []),
      ],
    })

    if (queued) {
      if (queued.ready) wakeReadyQueue(queued.ready)

      return c.json({ id, operationId: queued.id }, 202)
    }
    if (typeof selection === 'string')
      await bindManagedChief({ teamId, ownerId: userId }, channel.sessionId, selection, id)
    await postChannelMessage(channel, post)
    // Speaking in a channel is joining it, as it is anywhere else.
    if (userId !== channel.userId) await addConversationParticipants(channel.sessionId, [userId])

    return c.json({ id }, 201)
  })
}
