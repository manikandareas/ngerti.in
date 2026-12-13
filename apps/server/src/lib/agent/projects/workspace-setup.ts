import { agentConversations } from '../db/shared'
import { AppError } from '@/lib/errors'
import { operationStatus, reconcileProjectOperation } from './operations'
import { actionOperationId } from './action-command'
import { releaseConfirmedMutationLease } from './checkout-leases'
import { retryCompensatedLayout } from './multi-workspace'
import { projectWorkspaces, requireProjectWorkspace } from './workspace-store'
import type { ProjectWorkspace } from './workspace-store'
import type { ProjectScope } from './host'

export async function workspacePreparationStatus(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne(
    { sessionId, teamId: scope.teamId, userId: scope.ownerId },
    { projection: { workspace: 1 } },
  )
  const binding = task?.workspace

  if (!binding) return null
  if (!binding.projectId || !binding.workspaceId)
    return { state: binding.state, path: binding.path }
  const row = await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)
  const operationId = row.setupProgress?.operationId
  const setupOperation = operationId
    ? await operationStatus(scope, operationId).catch(() => null)
    : null
  const observed =
    setupOperation?.background &&
    setupOperation.status === 'unknown' &&
    Date.now() - setupOperation.updatedAt.getTime() > 2500
      ? await reconcileProjectOperation(scope, operationId!).catch(() => setupOperation)
      : setupOperation

  if (
    observed?.background &&
    ['failed', 'cancelled'].includes(binding.state ?? '') &&
    (observed.status === 'succeeded' || observed.status === 'failed')
  )
    await releaseConfirmedMutationLease(scope, observed.operationId)

  return {
    state: binding.state,
    path: row.path ?? binding.path,
    setupProgress: row.setupProgress,
    setupOperation: observed,
  }
}

/** A deliberate retry may repeat only a setup step with a confirmed failure. */
export async function retryFailedSetup(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne(
    { sessionId, teamId: scope.teamId, userId: scope.ownerId },
    { projection: { workspace: 1 } },
  )
  const binding = task?.workspace

  if (
    !binding?.projectId ||
    !binding.workspaceId ||
    !['failed', 'cancelled'].includes(binding.state ?? '')
  )
    return { retried: 0 }
  const row = await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)

  return retryWorkspaceSetup(scope, row)
}

export async function retryWorkspaceSetup(scope: ProjectScope, row: ProjectWorkspace) {
  if (row.state !== 'failed') return { retried: 0 }
  if (await retryCompensatedLayout(scope, row)) return { retried: 1 }
  if (!row.setupActions?.length) return { retried: 0 }
  let retried = 0
  const setupActions = []

  for (const action of row.setupActions) {
    let status = await operationStatus(
      scope,
      actionOperationId(row._id, action, action.attempt),
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'project_operation_missing') return null
      throw error
    })

    if (status?.background && status.status === 'unknown') {
      status = await reconcileProjectOperation(scope, status.operationId)
      if (status.status === 'unknown' && status.cancelRequestedAt)
        throw new AppError(
          409,
          'project_operation_cancellation_pending',
          'The computer has not confirmed that setup stopped. Check the operation before retrying.',
        )
    }
    if (status?.status === 'failed') {
      await releaseConfirmedMutationLease(scope, status.operationId)
      setupActions.push({ ...action, attempt: action.attempt + 1 })
      retried++
    } else setupActions.push(action)
  }
  if (retried) {
    const result = await projectWorkspaces().updateOne(
      { _id: row._id, ...scope, state: 'failed', updatedAt: row.updatedAt },
      { $set: { setupActions, updatedAt: new Date() } },
    )

    if (!result.modifiedCount)
      throw new AppError(
        409,
        'project_workspace_conflict',
        'The workspace preparation changed. Retry again.',
      )
  }

  return { retried }
}
