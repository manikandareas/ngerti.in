import { taskReports } from './task-reports'
import { workPromptIds } from './work-prompts'
import { agentMessages } from './db/shared'
import { openInputRequests } from './db/pending-decision'
import { codeQueue } from './code-queue-store'
import { hasActiveAgentRunForSession } from './run-admission'
import { projectRuns } from './projects/project-runs'
import type { AgentConversation } from './db/shared'
import type { WorkLink } from './work-links'

export async function readState(task: AgentConversation, link?: WorkLink) {
  const { userId, sessionId, teamId } = task
  const prompts = link && workPromptIds(link)
  const relevant = (id: string) => !prompts || prompts.includes(id)
  const [active, queue, run, input, linkedReport] = await Promise.all([
    hasActiveAgentRunForSession(userId, sessionId),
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
    link
      ? agentMessages().findOne(
          { userId, sessionId, messageId: link.messageId },
          { projection: { index: 1 } },
        )
      : null,
    link && prompts && task.taskReport && task.taskReport.at >= link.createdAt
      ? taskReports().findOne(
          { userId, teamId, sessionId, promptMessageId: { $in: prompts } },
          { sort: { createdAt: -1 }, projection: { _id: 1, status: 1, summary: 1 } },
        )
      : null,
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
  const status =
    task.workspace?.state === 'failed' || (link?.failedAt && !link.status)
      ? 'failed'
      : queue?.hold || task.workspace?.state === 'cancelled' || task.delegation?.cancelledAt
        ? 'stopped'
        : needsInput
          ? 'needs_input'
          : task.workspace?.state === 'preparing' || (link && !link.status)
            ? 'preparing'
            : queue?.items.some((row) => relevant(row.id))
              ? 'queued'
              : (active && (!link || !run)) ||
                  queue?.delivering.some((row) => relevant(row.id)) ||
                  (!!run && ['pending', 'capturing', 'awaiting_end'].includes(run.state))
                ? 'working'
                : report?.status === 'failed' || report?.status === 'blocked'
                  ? 'failed'
                  : report?.status === 'done' || task.projectOrganization?.settledAt
                    ? 'done'
                    : report?.status === 'ready' ||
                        run?.state === 'ready' ||
                        run?.state === 'partial'
                      ? 'ready'
                      : report?.status === 'waiting'
                        ? 'waiting'
                        : link?.status && !input
                          ? 'queued'
                          : 'idle'

  return {
    status,
    needsInput,
    questionIds,
    runId: run && ['ready', 'partial'].includes(run.state) ? run._id : undefined,
    report: report?.summary,
    reportId: report?.id,
    revision:
      run?.updatedAt?.toISOString() ??
      task.transcriptUpdatedAt?.toISOString() ??
      task.lastActiveAt.toISOString(),
  }
}
