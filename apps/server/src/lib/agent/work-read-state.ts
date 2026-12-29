import { taskReports } from './task-reports'
import { workPromptIds } from './work-prompts'
import { agentMessages } from './db/shared'
import { openInputRequests } from './db/pending-decision'
import { codeQueue } from './code-queue-store'
import { listPendingFlowMessages } from './pending-queue'
import { projectRuns } from './projects/project-runs'
import { activeRunForSession, hasRunReservation } from './run-admission'
import type { AgentConversation } from './db/shared'
import type { WorkLink } from './work-links'

export async function readState(task: AgentConversation, link?: WorkLink) {
  const { userId, sessionId, teamId } = task
  const prompts = link && workPromptIds(link)
  const relevant = (id: string) => !prompts || prompts.includes(id)
  const [active, queue, run, input, linkedReport, waiting] = await Promise.all([
    activeRunForSession(userId, sessionId),
    task.workspace?.projectId ? codeQueue(userId, sessionId) : null,
    task.workspace?.workspaceId
      ? projectRuns().findOne(
          {
            ownerId: userId,
            teamId,
            sessionId,
            'checkout.workspaceId': task.workspace.workspaceId,
            ...(prompts ? { promptMessageId: { $in: prompts } } : {}),
          },
          { sort: { createdAt: -1 }, projection: { _id: 1, state: 1, updatedAt: 1 } },
        )
      : null,
    link && !task.delegation?.flow
      ? agentMessages().findOne(
          { userId, sessionId, messageId: link.messageId },
          { projection: { index: 1 } },
        )
      : null,
    link && prompts && task.taskReport && task.taskReport.at >= link.createdAt
      ? taskReports().findOne(
          { userId, teamId, sessionId, promptMessageId: { $in: prompts } },
          {
            sort: { createdAt: -1 },
            projection: {
              _id: 1,
              status: 1,
              summary: 1,
              postedAt: 1,
              deliveredAt: 1,
              droppedAt: 1,
              deliveryError: 1,
              quietAt: 1,
            },
          },
        )
      : null,
    task.delegation?.flow && !task.workspace?.projectId
      ? listPendingFlowMessages(userId, sessionId)
      : [],
  ])
  const report = link ? linkedReport && { ...linkedReport, id: linkedReport._id } : task.taskReport
  const questions = openInputRequests(task).filter(
    (request) => !link || link.questionIds?.includes(request.id),
  )
  const needsInput = questions.length > 0
  const questionIds = questions
    .filter(
      (item) =>
        !item.secretName &&
        !item.fields &&
        item.category !== 'credential' &&
        item.category !== 'integration' &&
        !item.channelId,
    )
    .map((item) => item.id)
  const flow = Boolean(task.delegation?.flow)
  const stop = task.workStop?.linkId === link?._id ? task.workStop : undefined
  const queuedFollowUps = waiting.filter((message) => Boolean(message.chat)).length
  const pending = waiting.some((message) => relevant(message.id) || Boolean(message.chat))
  // The queue removes a correction just before its new work link is recorded.
  // During that handoff a superseded result is neither visible nor a post failure.
  const replacing = Boolean(
    flow &&
    linkedReport?.droppedAt &&
    !stop &&
    (active ?? (await hasRunReservation(userId, sessionId))),
  )
  const revisionPending =
    replacing ||
    (pending && (link?.action === 'send' || queuedFollowUps > 0)) ||
    Boolean(queue?.items.some((row) => relevant(row.id) && link?.action === 'send'))

  function reportDelivery() {
    if (!flow || !linkedReport || linkedReport.quietAt) return
    if (linkedReport.postedAt) return 'posted'

    return linkedReport.droppedAt || linkedReport.deliveryError ? 'failed' : 'pending'
  }
  const delivery = reportDelivery()
  const state = () => {
    if (task.workspace?.state === 'failed' || (link?.failedAt && !link.status)) return 'failed'
    if (stop) {
      if (stop.state === 'stopped') return 'stopped'
      if (stop.state === 'unconfirmed' || Date.now() - stop.at.getTime() > 15_000) return 'unknown'

      return 'stopping'
    }
    if (queue?.hold || task.workspace?.state === 'cancelled' || task.delegation?.cancelledAt)
      return 'stopped'
    if (needsInput) return 'needs_input'
    if (task.workspace?.state === 'preparing' || (link && !link.status)) return 'preparing'
    if (pending || queue?.items.some((row) => relevant(row.id))) return 'queued'
    if (replacing) return active ? 'working' : 'preparing'
    if (link?.executionFailedAt && (!report || report.status === 'working')) return 'failed'
    if (report?.status === 'blocked') return 'blocked'
    if (report?.status === 'failed') return 'failed'
    if (report?.status === 'waiting') return 'waiting'
    if (report?.status === 'ready') return 'ready'
    if (flow && report?.status === 'done') return delivery === 'posted' ? 'done' : 'ready'
    if (
      (active && (!link || !run)) ||
      queue?.delivering.some((row) => relevant(row.id)) ||
      (run !== null && ['pending', 'capturing', 'awaiting_end'].includes(run.state))
    )
      return 'working'
    if (report?.status === 'done' || task.projectOrganization?.settledAt) return 'done'
    if (run?.state === 'ready' || run?.state === 'partial') return 'ready'
    if (flow) return 'unknown'

    return link?.status && !input ? 'queued' : 'idle'
  }
  const observed = state()
  const status =
    observed === 'unknown' && !stop && link?.status && (await hasRunReservation(userId, sessionId))
      ? 'preparing'
      : observed

  return {
    status,
    needsInput,
    questionIds,
    ...(active ? { streamId: active.streamId } : {}),
    canStop:
      flow &&
      !stop &&
      !task.delegation?.cancelledAt &&
      (active
        ? active.actorUserId === userId && !active.deferredHeartbeat
        : waiting.some((message) => message.source === 'agent.thread') ||
          Boolean(task.delegation?.pendingPrompt)),
    queuedFollowUps,
    revisionPending,
    delivery: stop || revisionPending ? undefined : delivery,
    runId: run && ['ready', 'partial'].includes(run.state) ? run._id : undefined,
    report: stop || revisionPending ? undefined : report?.summary,
    reportId: report?.id,
    revision:
      run?.updatedAt?.toISOString() ??
      task.transcriptUpdatedAt?.toISOString() ??
      task.lastActiveAt.toISOString(),
  }
}
