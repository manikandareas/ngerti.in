import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { parseLocalRuntimeId } from '../devices/local-runtime/address'
import { runtimeMatchesProjectComputer } from './computer'
import { resolveProjectComputer } from './host'
import { listProjects, requireProject } from './store'
import {
  planProjectWorkspace,
  prepareProjectWorkspace,
  requireProjectWorkspace,
  retryWorkspaceSetup,
} from './workspaces'
import { acquireCheckoutLease } from './checkout-leases'
import { assertTaskIdle } from './task-idle'
import { assertNoProjectTerminals } from './terminal-activity'
import { requireTaskCheckout } from './task-binding'
import type { TaskCheckout } from './task-binding'
import type { ProjectMoveInput } from './contracts'
import type { ProjectScope } from './host'
import type { AgentConversation } from '../db/shared'
import type { ClientSession } from 'mongodb'

type Binding = NonNullable<AgentConversation['workspace']>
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
const moves = () => db().collection<MoveReceipt>('agent_project_moves')
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const moveId = (scope: ProjectScope, sessionId: string, operationId: string) =>
  digest([scope.teamId, scope.ownerId, sessionId, operationId, 'project-move'])
const fingerprint = (targetId: string, request: ProjectMoveInput) => digest([targetId, request])
const equalBinding = (a: Binding | undefined, b: Binding | undefined) =>
  a?.projectId === b?.projectId &&
  a?.workspaceId === b?.workspaceId &&
  a?.scratchId === b?.scratchId &&
  a?.path === b?.path &&
  a?.runtimeId === b?.runtimeId &&
  a?.computer?.ownerId === b?.computer?.ownerId &&
  a?.computer?.deviceId === b?.computer?.deviceId
const scopeOf = (task: AgentConversation): ProjectScope => ({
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

function checkout(task: AgentConversation, binding: Binding): TaskCheckout {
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

/** Holds the same Task and checkout admission used by Project operations.
 * Source files are never moved or deleted. The destination is fully prepared
 * before the existing runtime move commits the new binding and old history. */
export async function prepareProjectRuntimeMove(
  task: AgentConversation,
  targetId: string,
  request: ProjectMoveInput | undefined,
  assertContinue: () => Promise<void>,
) {
  const binding = task.workspace

  if (!binding?.computer) return undefined
  const scope = scopeOf(task)
  const crossing = assertProjectMoveChoice(task, targetId, request)

  if (crossing && ['pending', 'failed'].includes(task.projectOrganization?.settlementStatus ?? ''))
    throw new AppError(
      409,
      'project_move_settlement_pending',
      'Finish the original Project settlement actions before moving.',
    )
  if (task.workspacePreparation && task.workspacePreparation.expiresAt > new Date())
    throw new AppError(
      409,
      'project_workspace_not_ready',
      'Wait for workspace preparation to finish before moving.',
    )
  if (!task.runtimeId)
    throw new AppError(409, 'project_move_invalid', 'The source runtime is missing.')
  const record =
    binding.projectId && binding.workspaceId
      ? await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)
      : null

  if (
    record &&
    (record.computer.ownerId !== binding.computer.ownerId ||
      record.computer.deviceId !== binding.computer.deviceId ||
      (record.state === 'ready' && record.path !== binding.path) ||
      (record.retention && (!crossing || record.retention.state !== 'removed')))
  )
    throw new AppError(
      409,
      'project_workspace_changed',
      'The source workspace must be reconciled before moving.',
    )
  if (!crossing && binding.state && binding.state !== 'ready')
    throw new AppError(
      409,
      'project_workspace_not_ready',
      'Prepare this workspace before switching its agent.',
    )
  // For a portable move a source Computer can be offline if there is no native
  // attachment or unknown work. The old folder and history are simply retained.
  const source = checkout(task, binding)
  const id = request
    ? moveId(scope, task.sessionId, request.operationId)
    : digest([
        scope,
        task.sessionId,
        task.runtimeId,
        targetId,
        binding.workspaceId ?? binding.path,
        'same-computer-move',
      ])
  const sourceLease = await acquireCheckoutLease(scope, source, 'mutation', digest([id, 'source']))
  let destinationLease: Awaited<ReturnType<typeof acquireCheckoutLease>> | undefined

  try {
    await assertTaskIdle(task)
    await assertNoProjectTerminals(source)
    await assertContinue()
    if (!crossing) {
      await requireTaskCheckout(scope, task.sessionId)
      const next = { ...binding, runtimeId: targetId }

      return {
        workspace: next,
        source: binding,
        crossing: false,
        assertHeld: async () => {
          await sourceLease.assertHeld()
          await assertContinue()
          await resolveProjectComputer(scope, binding.computer!.deviceId, binding.computer!.ownerId)
        },
        commitReceipt: async (_session?: ClientSession) => {},
        release: () => sourceLease.release(),
      }
    }
    const input = request!
    const project = await requireProject(scope, input.projectId)

    if (
      project.archivedAt ||
      project.unregisteredAt ||
      (input.projectRevision !== undefined && input.projectRevision !== project.revision) ||
      !runtimeMatchesProjectComputer(targetId, project.computer)
    )
      throw new AppError(
        409,
        'project_move_destination_invalid',
        'Choose an active Project on the selected Computer.',
      )
    await resolveProjectComputer(scope, project.computer.deviceId, project.computer.ownerId)
    const filter = { _id: id, ...scope, sessionId: task.sessionId }
    const hash = fingerprint(targetId, input)
    const now = new Date()
    const receipt = await moves().findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          ...filter,
          request: input,
          fingerprint: hash,
          targetRuntimeId: targetId,
          sourceRuntimeId: task.runtimeId,
          source: binding,
          state: 'preparing',
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )

    if (
      !receipt ||
      receipt.fingerprint !== hash ||
      receipt.sourceRuntimeId !== task.runtimeId ||
      !equalBinding(receipt.source, binding) ||
      receipt.state === 'committed'
    )
      throw new AppError(
        409,
        'project_move_conflict',
        'This move request already has a different source or destination.',
      )
    // A move's own receipt is its new managed workspace identity, so leaving
    // and returning to the same Project does not accidentally reuse old files.
    let planned = receipt.plannedWorkspaceId
      ? await requireProjectWorkspace(scope, project._id, receipt.plannedWorkspaceId)
      : await planProjectWorkspace(project, id, input.selection)

    if (!receipt.plannedWorkspaceId) {
      const recorded = await moves().updateOne(
        { ...filter, plannedWorkspaceId: { $exists: false } },
        { $set: { plannedWorkspaceId: planned._id, updatedAt: new Date() } },
      )

      if (!recorded.matchedCount)
        throw new AppError(409, 'project_move_conflict', 'The destination plan changed.')
    }
    if (receipt.destination && receipt.destination.workspaceId !== planned._id)
      throw new AppError(
        409,
        'project_move_conflict',
        'The destination checkout selection changed.',
      )
    const existing = await moves().findOne(filter)

    if (existing?.state === 'preparing' && planned.state === 'failed') {
      await retryWorkspaceSetup(scope, planned)
      planned = await requireProjectWorkspace(scope, project._id, planned._id)
    }
    const stillOwned = async () => {
      await sourceLease.assertHeld()
      await assertContinue()
    }
    const ready = await prepareProjectWorkspace(scope, project._id, planned._id, stillOwned)
    const next: Binding = {
      kind: 'folder',
      path: ready.path!,
      runtimeId: targetId,
      projectId: project._id,
      workspaceId: ready._id,
      computer: ready.computer,
      state: 'ready',
    }

    destinationLease = await acquireCheckoutLease(
      scope,
      checkout(task, next),
      'mutation',
      digest([id, 'destination']),
    )
    const assertHeld = async () => {
      await stillOwned()
      await destinationLease!.assertHeld()
      const latestProject = await requireProject(scope, project._id)

      if (
        latestProject.archivedAt ||
        latestProject.unregisteredAt ||
        latestProject.rootPath !== project.rootPath ||
        latestProject.revision !== project.revision ||
        !runtimeMatchesProjectComputer(targetId, latestProject.computer)
      )
        throw new AppError(
          409,
          'project_move_destination_invalid',
          'The destination Project changed before the move completed.',
        )
      await resolveProjectComputer(
        scope,
        latestProject.computer.deviceId,
        latestProject.computer.ownerId,
      )
    }

    await assertHeld()
    await assertNoProjectTerminals(checkout(task, next))
    const checked = await prepareProjectWorkspace(scope, project._id, planned._id, assertHeld)

    if (checked.path !== next.path)
      throw new AppError(409, 'project_workspace_changed', 'The destination checkout changed.')
    const saved = await moves().updateOne(
      { ...filter, fingerprint: hash, state: { $ne: 'committed' } },
      {
        $set: { state: 'ready', destination: next, updatedAt: new Date() },
      },
    )

    if (!saved.matchedCount)
      throw new AppError(409, 'project_move_conflict', 'The move receipt changed.')

    return {
      workspace: next,
      source: binding,
      crossing: true,
      assertHeld,
      commitReceipt: async (session?: ClientSession) => {
        const result = await moves().updateOne(
          { ...filter, fingerprint: hash, state: 'ready' },
          { $set: { state: 'committed', updatedAt: new Date() } },
          { session },
        )

        if (!result.matchedCount)
          throw new AppError(409, 'project_move_conflict', 'The move receipt changed.')
      },
      release: async () => {
        try {
          await destinationLease?.release()
        } finally {
          await sourceLease.release()
        }
      },
    }
  } catch (error) {
    try {
      await destinationLease?.release()
    } finally {
      await sourceLease.release()
    }
    throw error
  }
}
