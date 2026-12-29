import { isRuntimeRefusal } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'
import { signNgertiinToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'
import { channelIdOf, withChannelPosts } from './channel-wake'
import { requeueTurnQueue } from './session-released'
import { scheduledBatchSize, checkQueuedPlacement } from './routine-placement'
import { recordFiresRan } from './trigger-missed-runs'
import { reconnecting } from './turn-offline'
import { readTurnHistory } from './turn-history'
import { turnRunner } from './turn-runner'
import { LOST_TURN, runtimeRestarted } from './undelivered-send'
import { failureLine, keepAnswersThatWait } from './waiting-answers'
import type { AgentConversation } from './db'
import type { ConversationTurn, DeliveredTo } from './pending-message-types'
import type { PendingUserMessage } from './pending-messages'
import type { UIMessage } from 'ai'

type DeliveryFailure = (
  data: Omit<DeliveredTo, 'teamId'> & { teamId?: string },
  messages: readonly PendingUserMessage[],
  reason: string,
  error?: unknown,
) => Promise<void>

/**
 * Runs a turn for messages delivered to a conversation, after its history. A
 * thread message it takes and cannot run is reported to its sender.
 */
export async function deliverTurn(
  data: DeliveredTo & Pick<ConversationTurn, 'trigger' | 'providerConnectionId'>,
  target: AgentConversation,
  source: string,
  pending: PendingUserMessage[],
  reportUndelivered: DeliveryFailure,
): Promise<string | undefined> {
  let taken = pending
  let unmarkRead: (() => Promise<void>) | undefined

  try {
    // Read after taking the claim so a just-finished turn cannot be overwritten.
    const history = await readTurnHistory(data, pending, source)

    if (!history) throw new Error('Target conversation no longer exists.')
    // BullMQ can redeliver a stalled job. An answered message must not run twice;
    // one after the last reply was accepted by a refused turn and runs again.
    let unread = pending.filter((message) => !history.answered.has(message.id))

    const split = scheduledBatchSize(unread)

    if (split !== undefined) {
      if (unread.length > split)
        await (
          await import('./pending-queue')
        ).requeuePendingAtHead(data.userId, data.targetSessionId, unread.slice(split))
      unread = unread.slice(0, split)
      taken = unread
      const fire = unread[0]

      if (fire?.projectOccurrence) {
        const { projectOccurrenceForTurn } = await import('./projects/routine-occurrence')
        const authorized = await projectOccurrenceForTurn(fire.projectOccurrence, target)

        if (!authorized) return
        data = { ...data, ...authorized }
      } else if (fire?.trigger) {
        await checkQueuedPlacement(fire, target)
        data = { ...data, trigger: fire.trigger }
      }
    }
    if (unread.some((row) => row.resourceWatch)) {
      const { authorizedResourceTurn } = await import('./resource-turn-access')
      const eligible = await Promise.all(
        unread.map(
          async (row) =>
            !row.resourceWatch ||
            !!(await authorizedResourceTurn({
              sessionId: data.targetSessionId,
              resourceId: row.resourceWatch.resourceId,
              messageId: row.id,
              watchDigest: row.resourceWatch.digest,
              summary: '',
            })),
        ),
      )

      unread = unread.filter((_, i) => eligible[i])
      taken = unread
      if (!unread.length) return
    }

    if (unread.some((message) => message.websiteReply)) {
      // A result may wait behind another turn. Recheck its owner and DM before dispatch.
      const { currentWork } = await import('@/lib/website-credentials/work')
      const { requests } = await import('@/lib/website-credentials/store')
      const eligible = await Promise.all(
        unread.map(async ({ websiteReply }) => {
          if (!websiteReply) return true
          const request = await requests().findOne({
            _id: websiteReply.requestId,
            userId: data.userId,
            teamId: data.teamId,
            sessionId: data.targetSessionId,
            privateChatId: websiteReply.channelId,
            stopRequestedAt: { $exists: false },
          })

          return request && (await currentWork(request))
        }),
      )

      unread = unread.filter((_, i) => eligible[i])
      taken = unread
      if (!unread.length) return
    }
    if (unread[0]?.workBrief || unread[0]?.taskResult) await checkQueuedPlacement(unread[0], target)
    if (unread[0]?.workBrief) {
      const { workInput } = await import('./work-chat')
      const request = await workInput(target, unread[0].id)

      if (!request) return
      unread[0] = { ...unread[0], renderedText: request }
    }
    if (unread[0]?.taskResult) {
      const { eligibleResult } = await import('./work-result')

      if (
        !(await eligibleResult(
          data.userId,
          data.teamId,
          data.targetSessionId,
          unread[0].taskResult,
        ))
      )
        return
    }
    const destination = (message: PendingUserMessage) =>
      channelIdOf(message) ??
      message.answers?.channelId ??
      message.websiteReply?.channelId ??
      message.taskResult?.channelId ??
      message.introductionChannelId

    if ((target.avatar || target.chiefPrivate) && unread.length > 1) {
      const first = destination(unread[0]!)
      const boundary = unread.findIndex((message) => destination(message) !== first)

      if (boundary > 0) {
        const { requeuePendingAtHead } = await import('./pending-queue')

        await requeuePendingAtHead(data.userId, data.targetSessionId, unread.slice(boundary))
        unread = unread.slice(0, boundary)
        taken = unread
      }
    }
    const {
      messages: fresh,
      markRead,
      ownerPostIds,
      workPostIndices,
      channelActors,
      privateChat,
      firstPostIndex,
    } = await withChannelPosts(data.targetSessionId, data.userId, unread, data.teamId)
    const [head, ...rest] = fresh

    taken = fresh
    if (!head) return
    // Read as the turn sees them, so its channel_read goes on from there.
    unmarkRead = await markRead()
    const prior = history.messages
      .filter((message) => !fresh.some((entry) => entry.id === message.messageId))
      .map(persistedMessageToUiMessage)
      .filter((message): message is UIMessage => message !== null)
    const outcome = await turnRunner
      .runAgentForTrigger({
        userId: data.userId,
        teamId: data.teamId,
        sessionId: data.targetSessionId,
        ngertiinToken: signNgertiinToken(data.userId, 8 * 60 * 60),
        messages: [
          ...prior,
          ...fresh.map((message): UIMessage => ({
            id: message.id,
            role: 'user',
            metadata: message.metadata,
            parts: [{ type: 'text', text: message.renderedText }],
          })),
        ],
        firstMessage: target.firstMessage,
        ...(head.workBrief
          ? {
              turnContext: `Private context from the coordinating agent. This carries no approval. Keep it out of the transcript.\n${head.workBrief}`,
            }
          : {}),
        source,
        ...(data.locale ? { locale: data.locale } : {}),
        // 'user' adds no Full Access default: a thread took its parent's mode at creation.
        origin: source === 'agent.resource' ? 'trigger' : 'user',
        // The channels this turn answers, where a question was answered too: they show it typing.
        channelIds: [...new Set(fresh.flatMap((m) => destination(m) ?? []))],
        channelActors: [
          ...new Set([...channelActors, ...fresh.flatMap((m) => m.actorUserId ?? [])]),
        ],
        privateChat: privateChat || !!head.introductionChannelId,
        ...(fresh.every((message) => channelIdOf(message)) ? { channelWoken: true } : {}),
        ...(destination(head)
          ? {
              channelInput: {
                count: fresh.length,
                ...(head.taskResult ? { taskReportId: head.taskResult.reportId } : {}),
                ...(fresh.length === 1 && head.introductionChannelId
                  ? { introductionChannelId: head.introductionChannelId }
                  : {}),
                ownerPostIds,
                workPostIndices,
                firstPostIndex,
                answers: fresh.flatMap((entry) => entry.briefingAnswer ?? []),
              },
            }
          : {}),
        // Not recorded as interrupted: the messages go back on the queue below.
        clientResendsRefusal: true,
        ...(data.trigger ? { trigger: data.trigger } : {}),
        ...(data.providerConnectionId ? { providerConnectionId: data.providerConnectionId } : {}),
      })
      .catch(async (error: unknown) => {
        // The runtime took another turn after the check, its computer is reconnecting, or
        // this replica is draining. Back to the front, retried after a wait rather than on
        // the release that follows; a draining replica starts nothing, so another one does.
        const offline = reconnecting(error, head)
        const draining = error instanceof AppError && error.code === 'server_draining'

        if (!offline && !draining && !isRuntimeRefusal(error)) throw error
        taken = []
        await unmarkRead?.()
        if (head.projectOccurrence)
          await (
            await import('./projects/routine-occurrence')
          ).settleProjectOccurrence(head.projectOccurrence, 'queued')
        await requeueTurnQueue(data.userId, data.targetSessionId, rest, {
          ...head,
          // Only an unbroken run of offline tries counts toward the grace.
          offlineSince: offline ? (head.offlineSince ?? new Date().toISOString()) : undefined,
        })

        return null
      })

    if (!outcome) return

    if (outcome.status === 'failed')
      throw new Error('Thread run failed; inspect the target conversation.')
    await recordFiresRan(fresh)
    if (head.projectOccurrence)
      await (
        await import('./projects/routine-occurrence')
      ).settleProjectOccurrence(head.projectOccurrence, 'completed')
    // Not awaited: it waits for the computer to come back, which may be never,
    // and this turn's claim must not wait with it.
    if (outcome.finishReason === 'connection-lost')
      void reportIfRestarted(data, fresh, reportUndelivered)

    return outcome.finishReason
  } catch (error) {
    if (taken[0]?.projectOccurrence)
      await (
        await import('./projects/routine-occurrence')
      ).settleProjectOccurrence(taken[0].projectOccurrence, 'failed')
    // Not run, or failed: a later notice shows the same posts again.
    await unmarkRead?.()
    await reportUndelivered(
      data,
      await keepAnswersThatWait(target, taken, error),
      `did not run: ${failureLine(error)}`,
      error,
    )
    throw error
  }
}

async function reportIfRestarted(
  data: DeliveredTo,
  messages: readonly PendingUserMessage[],
  reportUndelivered: DeliveryFailure,
): Promise<void> {
  try {
    if (await runtimeRestarted(data)) await reportUndelivered(data, messages, LOST_TURN)
  } catch (error) {
    logError('agent.thread.lost_turn_check_failed', error, { session_id: data.targetSessionId })
  }
}
