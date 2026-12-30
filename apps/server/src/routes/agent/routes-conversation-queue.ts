// The session queue, as the people in a conversation see it: what waits to
// run, in order. Only a message's sender can take it back.

import {
  codeQueue,
  resumeCodeQueue,
  reviseCodeMessage,
  reviewCodeDelivery,
} from '@/lib/agent/code-queue'
import { getReadableConversation } from '@/lib/agent/db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { TRANSCRIPT_SOURCES } from '@/lib/agent/pending-message-types'
import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { hasActiveAgentRunForSession } from '@/lib/agent/run-admission'
import { sessionReleased } from '@/lib/agent/session-released'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { takeWaiting, waitingMessages } from '@/lib/cloud-compute/queue'
import { AppError } from '@/lib/errors'

import { visibleDelivery } from './errors'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

async function readableConversation(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')

  return { userId, conversation }
}

export async function queued(conversation: { userId: string; sessionId: string }) {
  const queue = await listPendingUserMessages(conversation.userId, conversation.sessionId)

  return queue.filter((message) =>
    (TRANSCRIPT_SOURCES as readonly string[]).includes(message.source),
  )
}

agent.get('/conversations/:sessionId/queue', async (c) => {
  const { userId, conversation } = await readableConversation(c)
  const owner = conversation.userId

  const control = conversation.workspace?.projectId
    ? await codeQueue(owner, conversation.sessionId)
    : null

  return c.json({
    ...(control
      ? {
          control: {
            revision: control.revision,
            held: Boolean(control.hold),
            reason: control.hold?.reason,
            ...(control.hold?.reason === 'delivery_unknown' && owner === userId
              ? {
                  uncertain: control.items
                    .filter((item) => control.hold?.uncertain?.includes(item.id))
                    .map((item) => ({
                      id: item.id,
                      text: visibleDelivery(item.metadata, item.renderedText),
                    })),
                }
              : {}),
            settling:
              control.delivering.length > 0 ||
              (Boolean(control.hold) &&
                (await hasActiveAgentRunForSession(owner, conversation.sessionId))),
            canResume: owner === userId && (await canReplyIn(conversation, userId)),
          },
        }
      : {}),
    messages: (control
      ? control.items.filter((item) =>
          (TRANSCRIPT_SOURCES as readonly string[]).includes(item.source),
        )
      : [...(await queued(conversation)), ...(await waitingMessages(conversation, userId))]
    ).map((message) => ({
      id: message.id,
      source: message.source,
      senderUserId: message.actorUserId ?? owner,
      mine: message.source === 'app' && (message.actorUserId ?? owner) === userId,
      text: visibleDelivery(message.metadata, message.renderedText),
      receivedAt: message.receivedAt,
      ...(message.metadata ? { metadata: message.metadata } : {}),
      ...(message.chat ? { streamId: message.chat.streamId } : {}),
    })),
  })
})

agent.post('/conversations/:sessionId/queue/control', async (c) => {
  const { userId, conversation } = await readableConversation(c)
  const { sessionId, userId: owner } = conversation

  if (
    !conversation.workspace?.projectId ||
    conversation.archivedAt ||
    conversation.memberArchivedAt?.[userId] ||
    !(await canReplyIn(conversation, userId))
  )
    throw new AppError(403, 'conversation_read_only', 'This queue is unavailable.')
  const body = await c.req.json<{ revision: number; action: string; id?: string; text?: string }>()

  if (!Number.isSafeInteger(body.revision))
    throw new AppError(400, 'invalid_request', 'Queue revision required.')
  const { requireProject } = await import('@/lib/agent/projects/store')
  const project = await requireProject(
    { teamId: conversation.teamId!, ownerId: owner },
    conversation.workspace.projectId,
  )

  if (project.archivedAt || project.unregisteredAt)
    throw new AppError(409, 'project_archived', 'Restore the project first.')
  if (body.action === 'resume' || body.action === 'review') {
    if (c.get('cliToken')?.kind === 'agent' || userId !== owner)
      throw new AppError(403, 'queue_owner_required', 'Only the task owner can resume this queue.')
    if (await hasActiveAgentRunForSession(owner, sessionId))
      throw new AppError(409, 'stop_pending', 'Wait for the current run to stop.')
    if (liveAttachment(conversation)) {
      const state = await conversationExecutionState(conversation)

      if (state.state === 'disconnected' || !state.actions?.send)
        throw new AppError(
          409,
          'stop_pending',
          'Reconnect and confirm the agent is idle before resuming.',
        )
    }
    if (body.action === 'review') {
      const reviewed = await reviewCodeDelivery(owner, sessionId, body.revision)

      if (reviewed.length) {
        const { reportUndelivered } = await import('@/lib/agent/conversation-turn')

        await reportUndelivered(
          { userId: owner, teamId: conversation.teamId, targetSessionId: sessionId },
          reviewed,
          'could not be confirmed and was set aside without automatic retry.',
        )
      }

      return c.json({ ok: true })
    }
    if (!(await resumeCodeQueue(owner, sessionId, body.revision)))
      throw new AppError(409, 'queue_conflict', 'Refresh the queue.')
    sessionReleased(owner, sessionId)
  } else if (
    (body.action === 'up' || body.action === 'down' || body.action === 'edit') &&
    typeof body.id === 'string' &&
    (body.text === undefined || typeof body.text === 'string')
  ) {
    if (
      !(await reviseCodeMessage(
        owner,
        sessionId,
        userId,
        body.revision,
        body.id,
        body.action,
        body.text,
      ))
    )
      throw new AppError(409, 'queue_conflict', 'Refresh the queue.')
  } else throw new AppError(400, 'invalid_request', 'Invalid queue action.')

  return c.json({ ok: true })
})

const TAKEABLE = new Set(['app', 'mcp'])

/** Takes the sender's own waiting message off the queue, so nothing else can run it. */
export async function takeOwnQueued(
  conversation: { userId: string; sessionId: string; teamId?: string; delegation?: { flow?: boolean } },
  userId: string,
  messageId: string,
) {
  const cloudMessage = await takeWaiting(conversation, userId, messageId)

  if (cloudMessage) return cloudMessage
  const message = (await queued(conversation)).find((entry) => entry.id === messageId)

  if (!message) throw new AppError(404, 'not_found', 'This message is no longer waiting')
  // A message sent through the app or an MCP client is its sender's to take back.
  if (!TAKEABLE.has(message.source) || (message.actorUserId ?? conversation.userId) !== userId)
    throw new AppError(403, 'not_sender', 'Only the person who sent a message can take it back')
  const removed = await removePendingUserMessage(
    conversation.userId,
    conversation.sessionId,
    messageId,
  )

  if (!removed) throw new AppError(404, 'not_found', 'This message is no longer waiting')

  if (conversation.delegation?.flow && conversation.teamId) {
    const { announceWork } = await import('@/lib/agent/work-events')

    void announceWork(conversation.teamId, conversation.sessionId)
  }

  return message
}

agent.delete('/conversations/:sessionId/queue/:messageId', async (c) => {
  const { userId, conversation } = await readableConversation(c)
  const message = await takeOwnQueued(conversation, userId, c.req.param('messageId'))

  return c.json({
    ok: true,
    text: message.renderedText,
    ...(message.chat ? { message: message.chat.message } : {}),
  })
})
