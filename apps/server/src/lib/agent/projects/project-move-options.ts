import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { parseLocalRuntimeId } from '../devices/local-runtime/address'
import { runtimeMatchesProjectComputer } from './computer'
import { resolveProjectComputer } from './host'
import { listProjects } from './store'
import type { TaskCheckout } from './task-binding'
import type { ProjectMoveInput } from './contracts'
import type { ProjectScope } from './host'
import type { AgentConversation } from '../db/shared'

export type Binding = NonNullable<AgentConversation['workspace']>
type MoveReceipt = ProjectScope & {
  _id: string
  sessionId: string
  request: ProjectMoveInput
  targetRuntimeId: string
  sourceRuntimeId: string
  source: Binding
  fingerprint: string
  plannedWorkspaceId?: string
  destination?: Binding
  state: 'preparing' | 'ready' | 'committed'
  createdAt: Date
  updatedAt: Date
}
export const moves = () => db().collection<MoveReceipt>('agent_project_moves')
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const moveId = (scope: ProjectScope, sessionId: string, operationId: string) =>
  digest([scope.teamId, scope.ownerId, sessionId, operationId, 'project-move'])
export const fingerprint = (targetId: string, request: ProjectMoveInput) =>
  digest([targetId, request])
export const equalBinding = (a: Binding | undefined, b: Binding | undefined) =>
  a?.projectId === b?.projectId &&
  a?.workspaceId === b?.workspaceId &&
  a?.scratchId === b?.scratchId &&
  a?.path === b?.path &&
  a?.runtimeId === b?.runtimeId &&
  a?.computer?.ownerId === b?.computer?.ownerId &&
  a?.computer?.deviceId === b?.computer?.deviceId
export const scopeOf = (task: AgentConversation): ProjectScope => ({
  teamId: task.teamId!,
  ownerId: task.userId,
})

export function assertProjectMoveChoice(
  task: AgentConversation,
  targetId: string,
  request?: ProjectMoveInput,
) {
  const computer = task.workspace?.computer
  const crossing = Boolean(computer && !runtimeMatchesProjectComputer(targetId, computer))

  if (crossing && !request)
    throw new AppError(
      409,
      'project_move_destination_required',
      'Choose a destination Project and checkout on the target Computer. Only conversation history moves.',
    )
  if (
    request &&
    (!computer ||
      (!crossing &&
        (task.runtimeId !== targetId ||
          !request.sourceWorkspaceId ||
          request.projectRevision === undefined)))
  )
    throw new AppError(
      409,
      'project_move_invalid',
      'Use the current connection to change Projects on this Computer.',
    )
  if (request?.sourceWorkspaceId && request.sourceWorkspaceId !== task.workspace?.workspaceId)
    throw new AppError(
      409,
      'project_move_conflict',
      'This Task has moved since you opened the picker. Check the current workspace.',
    )
  if (request && !crossing && request.projectId === task.workspace?.projectId)
    throw new AppError(409, 'project_move_invalid', 'Choose another Project to move this Task.')

  return crossing || Boolean(request)
}

export async function projectMoveOptions(task: AgentConversation, targetId: string) {
  const sameRuntime = task.runtimeId === targetId

  if (
    !task.workspace?.computer ||
    (!sameRuntime && runtimeMatchesProjectComputer(targetId, task.workspace.computer))
  )
    return undefined
  const scope = scopeOf(task)
  const ref = parseLocalRuntimeId(targetId)
  const empty = { required: true as const, projects: [] }

  if (!ref) return empty
  try {
    await resolveProjectComputer(scope, ref.deviceId, ref.userId)
  } catch {
    return empty
  }
  const projects = (await listProjects(scope))
    .filter(
      (project) =>
        !project.archivedAt &&
        !project.unregisteredAt &&
        (!sameRuntime || project.id !== task.workspace?.projectId) &&
        runtimeMatchesProjectComputer(targetId, project.computer),
    )
    .map(({ id, name, rootPath, revision }) => ({ id, name, rootPath, revision }))
  const latest = await moves().findOne(
    {
      ...scope,
      sessionId: task.sessionId,
      sourceRuntimeId: task.runtimeId,
      targetRuntimeId: targetId,
      state: { $in: ['preparing', 'ready'] },
    },
    { sort: { updatedAt: -1 } },
  )

  return {
    required: true as const,
    sourceWorkspaceId: task.workspace.workspaceId,
    sameComputer: sameRuntime,
    projects,
    ...(latest &&
    equalBinding(latest.source, task.workspace) &&
    projects.some((p) => p.id === latest.request.projectId)
      ? { pending: latest.request }
      : {}),
  }
}

/** Only a committed receipt for the exact destination and current Task is an idempotent success. */
export async function committedProjectMove(
  task: AgentConversation,
  targetId: string,
  request: ProjectMoveInput,
) {
  const scope = scopeOf(task)
  const row = await moves().findOne({
    _id: moveId(scope, task.sessionId, request.operationId),
    ...scope,
    sessionId: task.sessionId,
  })

  if (
    !row ||
    row.fingerprint !== fingerprint(targetId, request) ||
    row.state !== 'committed' ||
    task.runtimeId !== targetId ||
    !equalBinding(task.workspace, row.destination)
  )
    throw new AppError(
      409,
      'project_move_conflict',
      'This move request does not match the Task’s current destination.',
    )

  return row.destination!
}

export function checkout(task: AgentConversation, binding: Binding): TaskCheckout {
  if (!binding.computer) throw new Error('Project computer missing.')

  return {
    path: binding.path,
    repositoryRoot: null,
    computer: binding.computer,
    projectId: binding.projectId,
    workspaceId: binding.workspaceId,
    runtimeId: binding.runtimeId,
    sessionId: task.sessionId,
  }
}
