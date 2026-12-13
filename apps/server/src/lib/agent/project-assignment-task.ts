import { createHash } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { agentConversations, getConversationBySessionId, upsertConversationShell } from './db'
import { getSessionBypass, initializeSessionBypass } from './auto-mode/store'
import { claimAgentRunForSession } from './run-admission'
import { delegatedProjectBinding, prepareDelegatedWorkspace } from './projects/delegation-workspace'
import type { AgentConversation } from './db'
import type { BotAssignment } from './bot-assignments'

export function assignmentTaskId(id: string) {
  const digest = createHash('sha256')
    .update('project-assignment:' + id)
    .digest('hex')

  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`
}

/** The Task belongs to the specialist Bot, without moving its persistent chat,
 * borrowing the coordinator's credential selection, or creating another Bot. */
export async function prepareAssignmentTask(
  assignment: BotAssignment,
  coordinator: AgentConversation,
  worker: AgentConversation,
) {
  const sessionId = assignment.taskSessionId

  if (!sessionId || !assignment.workspace)
    throw new Error('Project assignment is missing its Task.')
  const scope = { ownerId: assignment.userId, teamId: assignment.teamId }
  const filter = { sessionId, userId: scope.ownerId, teamId: scope.teamId }
  const release = await claimAgentRunForSession(scope.ownerId, sessionId, true)

  if (!release)
    throw new AppError(
      409,
      'project_assignment_busy',
      'The assignment Task is preparing. Retry the same assignment.',
    )
  try {
    let task: AgentConversation | null = await agentConversations().findOne(filter)

    if (!task) {
      const workspace = await delegatedProjectBinding(
        scope,
        coordinator,
        worker.runtimeId,
        sessionId,
        assignment.workspace,
      )

      if (!workspace?.projectId) throw new Error('Choose a registered Project for the assignment.')
      await upsertConversationShell({
        ...filter,
        title: `${worker.title}: ${assignment.instruction}`.slice(0, 160),
        firstMessage: assignment.instruction,
        locale: worker.metadata?.locale ?? 'en',
        agentRuntime: worker.agentRuntime,
        runtimeId: worker.runtimeId,
        runtimeLabel: worker.runtimeLabel,
        source: 'agent.thread',
        parentSessionId: worker.sessionId,
        parentGrants: worker,
        originChannelIds: assignment.originChannelIds,
        projectAssignment: { assignmentId: assignment._id, workerBotId: worker.sessionId },
        workspace,
      })
      task = await getConversationBySessionId(sessionId)
    }
    if (
      !task ||
      task.userId !== scope.ownerId ||
      task.teamId !== scope.teamId ||
      task.archivedAt ||
      task.parentSessionId !== worker.sessionId ||
      task.projectAssignment?.assignmentId !== assignment._id ||
      task.projectAssignment.workerBotId !== worker.sessionId
    )
      throw new Error('The existing assignment Task no longer belongs to the specialist Bot.')
    // Use the Task's persisted runtime on retries, not a later Bot migration.
    await prepareDelegatedWorkspace(scope, task, 'bot-assignment-' + assignment._id)
    await initializeSessionBypass(
      sessionId,
      scope.ownerId,
      await getSessionBypass(worker.sessionId, scope.ownerId),
    )
    if (!task.initialSessionConfig && task.runtimeId === worker.runtimeId) {
      const { currentPick, setThreadModel } = await import('./thread-runtime')

      await setThreadModel(sessionId, scope.ownerId, currentPick(worker), {
        actorId: scope.ownerId,
        agentSessionId: coordinator.sessionId,
        via: 'create_thread',
      }).catch((error) =>
        logError('agent.assignment.worker_model_failed', error, { session_id: sessionId }),
      )
    }

    return sessionId
  } finally {
    release()
  }
}
