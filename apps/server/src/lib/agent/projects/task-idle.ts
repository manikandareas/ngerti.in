import { codeQueueBlocked } from '../code-queue-store'
import { liveAttachment } from '../db/shared'
import { listPendingUserMessages } from '../pending-queue'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import type { AgentConversation } from '../db/shared'

export async function assertTaskIdle(task: AgentConversation) {
  if (
    task.workspace?.state === 'preparing' ||
    (task.workspacePreparation && task.workspacePreparation.expiresAt > new Date())
  )
    throw new AppError(
      409,
      'task_busy',
      'Stop or finish workspace preparation before changing this task.',
    )
  if (
    task.teamId &&
    task.workspace?.projectId &&
    task.workspace.workspaceId &&
    ['failed', 'cancelled'].includes(task.workspace.state ?? '')
  ) {
    const scope = { ownerId: task.userId, teamId: task.teamId }
    const { requireProjectWorkspace } = await import('./workspace-store')
    const { operationStatus } = await import('./operations')
    const workspace = await requireProjectWorkspace(
      scope,
      task.workspace.projectId,
      task.workspace.workspaceId,
    )
    const operationId = workspace.setupProgress?.operationId

    if (operationId) {
      const operation = await operationStatus(scope, operationId).catch((error) => {
        if (error instanceof AppError && error.code === 'project_operation_missing') return null
        throw error
      })

      if (operation?.status === 'unknown' || operation?.status === 'pending')
        throw new AppError(
          409,
          'task_busy',
          'Reconcile the previous setup operation before changing this task.',
        )
    }
  }
  if (
    (await listPendingUserMessages(task.userId, task.sessionId)).length ||
    (task.workspace?.projectId && (await codeQueueBlocked(task.userId, task.sessionId)))
  )
    throw new AppError(409, 'task_busy', 'Wait for queued messages before organizing this task.')
  await assertNativeTaskIdle(task)
}

export async function assertNativeTaskIdle(task: AgentConversation) {
  if (!liveAttachment(task)) return
  const state = await conversationExecutionState(task)

  if (
    !['idle', 'dormant'].includes(state.state) ||
    !state.actions?.send ||
    state.requestPending ||
    state.requests?.length ||
    state.automation?.running ||
    state.automation?.pending.length ||
    Object.values(state.asyncTasks ?? {}).some(
      (item) => !['completed', 'failed', 'cancelled', 'done', 'exited'].includes(item.state),
    ) ||
    state.tools?.some((tool) => tool.terminal?.status === 'running')
  )
    throw new AppError(409, 'task_busy', 'Wait for the agent and its background work to finish.')
}
