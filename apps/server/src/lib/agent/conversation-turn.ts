import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { agentMessages, getConversationBySessionId } from './db'
import { systemSender } from './message-metadata'
import { workspaceQueueBlocked } from './projects/checkout-leases'
import {
  buildPendingUserMessage,
  hasPendingUserMessage,
  enqueuePendingUserMessage,
} from './pending-messages'
import { retryQueuedTurn, sessionReleased } from './session-released'
import { recordFailedFires } from './trigger-failed-runs'
import { turnRunner } from './turn-runner'
import { keepUndelivered } from './undelivered-send'
import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { PendingUserMessage } from './pending-messages'

import { deliverTurn } from './turn-delivery'
import type { ConversationTurn, DeliveredTo } from './pending-message-types'

type TurnArgs = [
  data: ConversationTurn,
  target: AgentConversation,
  renderedText: string,
  source: 'agent.thread' | 'agent.resource',
  metadata: MessageMetadata,
]

/** Shared durable delivery path for agent messages and authenticated resource events. */
export async function executeConversationTurn(...args: TurnArgs): Promise<void> {
  await startConversationTurn(...args).then(({ run }) => run)
}

/**
 * Hands the message to the target: 'started' when it took the run (`run` settles
 * with the turn's finish reason), 'queued' when it waits behind the turns ahead
 * of it. Messages one sender left waiting run together in one turn, never folded into another
 * sender's.
 */
export async function startConversationTurn(
  ...[data, target, renderedText, source, metadata]: TurnArgs
): Promise<{ status: 'started' | 'queued'; run: Promise<string | undefined> }> {
  // Also the answer for a redelivery already accepted, not only for a busy target.
  const queued = { status: 'queued' as const, run: Promise.resolve(undefined) }

  // A stalled queue delivery may have reached an active turn before its ACK.
  if (await hasPendingUserMessage(data.userId, data.targetSessionId, data.messageId)) return queued

  if (
    await agentMessages().findOne(
      { sessionId: data.targetSessionId, userId: data.userId, messageId: data.messageId },
      { projection: { _id: 1 } },
    )
  )
    return queued
  const message = {
    ...buildPendingUserMessage({
      renderedText,
      metadata,
      source,
      actorUserId: data.triggerOwnerId ?? data.userId,
    }),
    id: data.messageId,
    ...(data.projectOccurrence ? { projectOccurrence: data.projectOccurrence } : {}),
    ...(data.trigger ? { trigger: data.trigger } : {}),
    ...((data.workBrief || data.taskResult || (data.trigger && !data.projectOccurrence)) &&
    target.runtimeId
      ? { placementRevision: await (await import('./routine-placement')).routinePlacement(target) }
      : {}),
    ...(data.resourceWatch ? { resourceWatch: data.resourceWatch } : {}),
    ...(data.introductionChannelId ? { introductionChannelId: data.introductionChannelId } : {}),
    ...(data.websiteReply ? { websiteReply: data.websiteReply } : {}),
    ...(data.workBrief ? { workBrief: data.workBrief } : {}),
    ...(data.taskResult ? { taskResult: data.taskResult } : {}),
    ...(data.answers ? { answers: data.answers } : {}),
    ...(data.briefingAnswer ? { briefingAnswer: data.briefingAnswer } : {}),
  }

  if (data.persistBeforeStart || data.queueOnly || (await workspaceQueueBlocked(target))) {
    if (!(await enqueuePendingUserMessage(data.userId, data.targetSessionId, message)))
      throw new AppError(
        429,
        'conversation_queue_unavailable',
        'Thread message could not be queued.',
      )
    // The queue starter still checks the current run, checkout lease and runtime.
    if (data.persistBeforeStart) sessionReleased(data.userId, data.targetSessionId)
    else retryQueuedTurn(data.userId, data.targetSessionId)

    return queued
  }
  const claim = await turnRunner.claimAgentRunOrEnqueue({
    userId: data.userId,
    sessionId: data.targetSessionId,
    message,
  })

  if (claim.mode === 'dropped')
    throw new AppError(429, 'conversation_queue_unavailable', 'Thread message could not be queued.')
  if (claim.mode === 'queued') return queued

  const run = async (): Promise<string | undefined> => {
    try {
      // A recovered queue already contains this delivery; never append it twice.
      return await runTurn(data, target, source, claim.carried.length ? claim.carried : [message])
    } finally {
      claim.release()
    }
  }

  return { status: 'started', run: run() }
}

export function runTurn(
  data: DeliveredTo & Pick<ConversationTurn, 'trigger' | 'providerConnectionId'>,
  target: AgentConversation,
  source: string,
  pending: PendingUserMessage[],
) {
  return deliverTurn(data, target, source, pending, reportUndelivered)
}

/**
 * The one rule for an accepted message: it runs as a turn of its target, or its
 * sender is told, once, that it did not. A thread message is answered in its
 * sender's thread; a person's send stays in the conversation, with the reason;
 * a channel's wake notice is a line in that channel; a Trigger's fire is
 * recorded on the Trigger, which has no sender to tell.
 */
export async function reportUndelivered(
  // No team when the target conversation is gone: the sender's own is the one it sent from.
  data: Omit<DeliveredTo, 'teamId'> & { teamId?: string },
  messages: readonly PendingUserMessage[],
  reason: string,
  error?: unknown,
): Promise<void> {
  await recordFailedFires(error, messages)
  for (const message of messages) {
    if (message.projectOccurrence)
      await (
        await import('./projects/routine-occurrence')
      ).settleProjectOccurrence(message.projectOccurrence, 'failed')
    if (message.taskResult) {
      const { taskReports } = await import('./task-reports')

      await taskReports().updateOne(
        { _id: message.taskResult.reportId, postedAt: { $exists: false } },
        { $set: { deliveryError: 'The Bot could not return this result. Check the Task.' } },
      )
      if (data.teamId) {
        const { announceWork } = await import('./work-events')

        await announceWork(data.teamId, message.taskResult.channelId)
      }
      continue
    }
    const senderId = message.metadata?.sourceSessionId

    await keepUndelivered(data, message, reason, error)
    // Only an agent's message is answered. The answer is Ngertiin's own notice,
    // never an agent's, so it is never reported back: threads cannot ping-pong.
    if (message.source !== 'agent.thread' || !senderId) continue
    const failed = (error: unknown) => {
      logError('agent.thread.undelivered_report_failed', error, {
        session_id: data.targetSessionId,
        source_session_id: senderId,
        message_id: message.id,
      })
    }

    try {
      const sender = await getConversationBySessionId(senderId)

      // The same owner and team the delivery was authorized for; an archived one is restored.
      if (
        sender?.userId !== data.userId ||
        !sender.teamId ||
        (data.teamId && sender.teamId !== data.teamId)
      )
        continue
      if (message.workBrief) {
        const { workLinks } = await import('./work-binding')
        const { announceWork } = await import('./work-events')
        const { latestWork, resolveWorkChat } = await import('./work-chat')
        const link = await workLinks().findOneAndUpdate(
          {
            userId: data.userId,
            teamId: sender.teamId,
            sourceId: senderId,
            targetId: data.targetSessionId,
            messageId: message.id,
          },
          { $set: { executionFailedAt: new Date() } },
        )

        if (!link) continue
        await announceWork(link.teamId, link.originId)
        const current = await resolveWorkChat(link)

        if (
          !current ||
          current.task.workStop?.linkId === link._id ||
          (await latestWork(link))?._id !== link._id
        )
          continue
      }
      const excerpt = message.renderedText.slice(0, 200)
      const notice = message.workBrief
        ? `The delegated turn for Task ${data.targetSessionId} did not finish normally. Check its state before continuing. Do not repeat uncertain effects or change the selected account. Its originating chat has a status card.`
        : `Your message to thread ${data.targetSessionId} ${reason} It began: "${excerpt}". Check that thread before resending anything, since work may be partly done. If its agent is unavailable, move it to a running agent (update_thread runtimeId) first.`
      // Not awaited: this turn still holds its own target, and the sender may be busy.
      const { run } = await startConversationTurn(
        {
          ...data,
          teamId: sender.teamId,
          targetSessionId: senderId,
          messageId: message.workBrief ? `failure-${message.id}` : randomUUID(),
          locale: data.locale ?? 'en',
        },
        sender,
        notice,
        'agent.resource',
        systemSender(
          'ngertiin',
          'Ngertiin',
          `/teams/${sender.teamId}/agent/${data.targetSessionId}`,
        ),
      )

      run.catch(failed)
    } catch (error) {
      failed(error)
    }
  }
}
