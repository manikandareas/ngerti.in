import { getConversationBySessionId } from './db'
import { agentMessages } from './db/shared'
import { hasWaitingMessageFrom } from './pending-queue'
import { latestWork, resolveWorkChat } from './work-chat'
import { announceWork } from './work-events'
import { digest, unavailable } from './work-binding'
import { workPromptIds } from './work-prompts'
import { taskReports } from './task-reports'

import type { TaskReport } from './task-reports'

// The original chat, admitted action and visible result must all agree. A later
// correction, moved Task or changed audience invalidates a waiting delivery.
export async function resultDestination(report: TaskReport) {
  const { userId, teamId, sessionId: targetId, parentSessionId: sourceId, originId } = report

  if (!originId || !report.promptMessageId || report.droppedAt || report.quietAt) return
  const link = await latestWork({ userId, teamId, targetId, sourceId, originId })

  if (!link || !workPromptIds(link).includes(report.promptMessageId)) return
  const bound = await resolveWorkChat(link)

  if (
    !bound ||
    bound.task.delegation?.cancelledAt ||
    bound.task.taskReport?.id !== report._id ||
    bound.task.workStop?.linkId === link._id
  )
    return

  if (bound.task.delegation?.flow && (await hasWaitingMessageFrom(userId, targetId, userId))) return

  return { ...bound, link }
}

export async function eligibleResult(
  userId: string,
  teamId: string,
  parentSessionId: string,
  result: { reportId: string; channelId: string },
) {
  const report = await taskReports().findOne({
    _id: result.reportId,
    userId,
    teamId,
    parentSessionId,
    originId: result.channelId,
  })

  if (!report || report.postedAt) return false
  const bound = await resultDestination(report)

  if (!bound) {
    await taskReports().updateOne({ _id: report._id }, { $set: { droppedAt: new Date() } })

    return false
  }

  return !(await reconcileResult(report, bound.channel.userId))
}

export async function reserveResult(report: TaskReport, originId: string) {
  const destination = await resultDestination({ ...report, originId })

  if (!destination) return
  const reservedMessageId = `result-${digest([
    originId,
    report.parentSessionId,
    report.sessionId,
    report.promptMessageId,
    report.status === 'done' ? 'done' : report._id,
  ])}`

  await taskReports().updateOne({ _id: report._id }, { $set: { originId, reservedMessageId } })

  return {
    reportId: report._id,
    channelId: originId,
    ...(destination.link.action === 'direct' && { directRevision: true }),
  }
}

async function markPosted(report: TaskReport) {
  await taskReports().updateOne(
    { _id: report._id, postedAt: { $exists: false } },
    { $set: { postedAt: new Date() }, $unset: { deliveryError: '' } },
  )
  if (report.originId) await announceWork(report.teamId, report.originId)
}

// The message may have committed just before the worker lost its connection.
async function reconcileResult(report: TaskReport, channelOwner: string) {
  if (report.postedAt) return true
  if (!report.reservedMessageId || !report.originId) return false
  const visible = await agentMessages().findOne(
    {
      userId: channelOwner,
      sessionId: report.originId,
      messageId: report.reservedMessageId,
      'metadata.sender.type': 'agent',
      'metadata.sender.id': report.parentSessionId,
    },
    { projection: { _id: 1 } },
  )

  if (!visible) return false
  await markPosted(report)

  return true
}

export async function postResult(
  id: string,
  channelId: string,
  actor: { userId: string; teamId: string; sessionId: string; turnKey?: string; streamId?: string },
  post: (reservedId: string, replyTo?: string) => Promise<string | undefined>,
) {
  const report = await taskReports().findOne({
    _id: id,
    userId: actor.userId,
    teamId: actor.teamId,
    parentSessionId: actor.sessionId,
    originId: channelId,
  })
  const bound = report && (await resultDestination(report))
  const context = bound?.parent.claudeCodePreviewContext

  if (
    !report?.reservedMessageId ||
    !bound ||
    !actor.turnKey ||
    context?.activeTurnKey !== actor.turnKey ||
    context.activeTaskReportId !== id ||
    context.activeTurnStreamId !== actor.streamId
  )
    throw unavailable()
  if (await reconcileResult(report, bound.channel.userId)) return report.reservedMessageId
  const messageId = await post(report.reservedMessageId, bound.link.originMessageId)

  if (messageId !== report.reservedMessageId) throw unavailable()
  await markPosted(report)

  return messageId
}

export async function recoverVisibleResults() {
  const pending = await taskReports()
    .find({
      reservedMessageId: { $exists: true },
      postedAt: { $exists: false },
      droppedAt: { $exists: false },
      deliveredAt: { $exists: true },
      deliveryError: { $exists: false },
    })
    .sort({ checkedAt: 1, deliveredAt: 1 })
    .limit(50)
    .toArray()

  for (const report of pending) {
    const checkedAt = new Date()
    const claimed = await taskReports().updateOne(
      {
        _id: report._id,
        checkedAt: report.checkedAt ?? { $exists: false },
        postedAt: { $exists: false },
        droppedAt: { $exists: false },
      },
      { $set: { checkedAt } },
    )

    if (!claimed.modifiedCount) continue
    const channel = report.originId && (await getConversationBySessionId(report.originId))

    if (channel && (await reconcileResult(report, channel.userId))) continue
    if (!(await resultDestination(report))) {
      await taskReports().updateOne({ _id: report._id }, { $set: { droppedAt: checkedAt } })
      continue
    }
    if (!report.deliveredAt || checkedAt.getTime() - report.deliveredAt.getTime() < 60_000) continue

    // The queue accepted this turn. Recreate it only when there is no trace
    // of it in the queue, the running session or the parent transcript.
    const { userId, parentSessionId: sessionId } = report
    const messageId = `task-report-${report._id}`
    const { hasPendingUserMessage } = await import('./pending-messages')
    const { activeRunForSession } = await import('./run-admission')

    if (
      (await hasPendingUserMessage(userId, sessionId, messageId)) ||
      (await activeRunForSession(userId, sessionId))
    )
      continue

    const seen = await agentMessages().findOne(
      { userId, sessionId, messageId },
      { projection: { _id: 1 } },
    )

    if (seen) {
      // A parent turn that already ran may have performed external actions.
      // Never replay it just because its expected post did not appear.
      await taskReports().updateOne(
        { _id: report._id, postedAt: { $exists: false } },
        {
          $set: {
            deliveryError:
              'The result is available in the Task. Its chat delivery was not confirmed.',
          },
        },
      )
      if (report.originId) await announceWork(report.teamId, report.originId)
      continue
    }
    const { deliverTaskReport } = await import('./task-report-delivery')

    await deliverTaskReport(report._id, true)
  }
}
