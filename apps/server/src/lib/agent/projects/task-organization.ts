import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { agentConversations, liveAttachment } from '../db/shared'
import { claimAgentRunForSession } from '../run-admission'
import { AppError } from '@/lib/errors'
import { assertTaskIdle } from './task-idle'
import { runtimeMatchesProjectComputer } from './computer'
import { requireProject } from './store'
import {
  planProjectWorkspace,
  prepareProjectWorkspace,
  projectCheckoutOptions,
  requireProjectWorkspace,
} from './workspaces'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'

export const organizeProjectTaskInput = z
  .object({
    projectId: z.string().uuid().nullable().optional(),
    pinned: z.boolean().optional(),
    order: z.number().finite().nullable().optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
    settled: z.boolean().optional(),
    lastActiveAt: z.string().datetime({ offset: true }).optional(),
    snoozedUntil: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .refine((input) =>
    Object.keys(input).some((key) => key !== 'expectedRevision' && key !== 'lastActiveAt'),
  )

type Input = z.infer<typeof organizeProjectTaskInput>

async function moveWorkspace(
  scope: ProjectScope,
  task: AgentConversation,
  projectId: string | null,
): Promise<AgentConversation['workspace']> {
  if (
    task.workspace?.projectId &&
    task.workspace.workspaceId &&
    task.workspace.projectId !== projectId &&
    (await requireProjectWorkspace(scope, task.workspace.projectId, task.workspace.workspaceId))
      .retention
  )
    throw new AppError(
      409,
      'project_workspace_retained',
      'Recreate the retained workspace before changing its project.',
    )
  if (!projectId) {
    if (!task.workspace) return undefined
    const {
      projectId: _project,
      workspaceId: _workspace,
      state: _state,
      ...retained
    } = task.workspace

    return retained
  }
  if (task.workspace?.projectId === projectId) return task.workspace
  const project = await requireProject(scope, projectId)

  if (project.archivedAt || project.unregisteredAt)
    throw new AppError(
      409,
      'project_archived',
      'Restore this project before moving a task into it.',
    )
  if (!task.runtimeId || !runtimeMatchesProjectComputer(task.runtimeId, project.computer))
    throw new AppError(409, 'project_computer_mismatch', 'Choose a project on the task computer.')
  let selection: import('./contracts').WorkspaceSelection = { mode: 'root' }

  if (task.workspace?.path && task.workspace.path !== project.rootPath) {
    const options = await projectCheckoutOptions(scope, projectId)

    if (options.worktrees.some((tree) => !tree.unavailable && tree.path === task.workspace?.path))
      selection = { mode: 'existing', path: task.workspace.path }
  }
  const sameFolder = task.workspace?.path === project.rootPath || selection.mode === 'existing'

  if (
    !sameFolder &&
    (liveAttachment(task) ||
      (!task.workspace?.workspaceId && task.messageCount > 0 && !task.runtimeMigration))
  )
    throw new AppError(
      409,
      'project_native_workspace_established',
      'This task has an established native session. Fork it into the new checkout instead.',
    )
  const planned = await planProjectWorkspace(project, task.sessionId, selection)
  const ready = await prepareProjectWorkspace(scope, projectId, planned._id)

  return {
    kind: 'folder' as const,
    path: ready.path!,
    runtimeId: task.runtimeId,
    projectId,
    computer: project.computer,
    workspaceId: ready._id,
    state: 'ready' as const,
  }
}

export async function organizeProjectTask(scope: ProjectScope, sessionId: string, input: Input) {
  const filter = {
    sessionId,
    teamId: scope.teamId,
    userId: scope.ownerId,
    kind: { $ne: 'channel' as const },
    avatar: { $exists: false },
  }
  const task = await agentConversations().findOne(filter)

  if (!task) throw new AppError(404, 'task_not_found', 'Task not found.')
  if (input.snoozedUntil && new Date(input.snoozedUntil) <= new Date())
    throw new AppError(400, 'task_snooze_invalid', 'Choose a future time.')
  const revision = task.projectOrganization?.revision ?? 0
  const conflict = () =>
    new AppError(409, 'task_conflict', 'The task changed. Refresh and try again.')

  if (input.expectedRevision !== undefined && input.expectedRevision !== revision) throw conflict()
  const currentRevision =
    revision === 0
      ? {
          $or: [
            { 'projectOrganization.revision': { $exists: false } },
            { 'projectOrganization.revision': 0 },
          ],
        }
      : { 'projectOrganization.revision': revision }

  // Triage must not reserve or interrupt a running checkout.
  if (input.projectId === undefined && input.settled === undefined) {
    if (!task.workspace?.projectId)
      throw new AppError(409, 'project_selection_required', 'Choose a registered project.')
    const updated = await agentConversations().findOneAndUpdate(
      // A snooze sent after reconnection cannot suppress intervening activity.
      {
        ...filter,
        ...currentRevision,
        'workspace.projectId': task.workspace.projectId,
        ...(input.snoozedUntil && input.lastActiveAt
          ? { lastActiveAt: new Date(input.lastActiveAt) }
          : {}),
        runtimeOperation: { $exists: false },
        archivedAt: { $exists: false },
      },
      {
        $set: {
          'projectOrganization.revision': revision + 1,
          ...(input.order != null ? { 'projectOrganization.order': input.order } : {}),
          ...(input.pinned !== undefined ? { 'projectOrganization.pinned': input.pinned } : {}),
          ...(input.snoozedUntil === undefined
            ? {}
            : {
                'projectOrganization.snoozedAt': input.snoozedUntil ? new Date() : null,
                'projectOrganization.snoozedUntil': input.snoozedUntil
                  ? new Date(input.snoozedUntil)
                  : null,
              }),
        },
        ...(input.order === null ? { $unset: { 'projectOrganization.order': '' as const } } : {}),
      },
      { returnDocument: 'after' },
    )

    if (!updated) throw conflict()

    return { workspace: updated.workspace, projectOrganization: updated.projectOrganization }
  }
  const release = await claimAgentRunForSession(scope.ownerId, sessionId, true)

  if (!release) throw new AppError(409, 'task_busy', 'Wait for the current response to finish.')
  const token = randomUUID()

  try {
    const locked = await agentConversations().findOneAndUpdate(
      {
        $and: [currentRevision],
        archivedAt: { $exists: false },
        ...filter,
        $or: [
          { runtimeOperation: { $exists: false } },
          { 'runtimeOperation.expiresAt': { $lte: new Date() } },
        ],
      },
      { $set: { runtimeOperation: { token, expiresAt: new Date(Date.now() + 5 * 60_000) } } },
      { returnDocument: 'after' },
    )

    if (!locked) throw new AppError(409, 'task_busy', 'This task is being changed.')
    await assertTaskIdle(locked)
    if (
      input.projectId !== undefined &&
      input.projectId !== (locked.workspace?.projectId ?? null) &&
      locked.projectOrganization?.settlementStatus === 'pending'
    )
      throw new AppError(409, 'task_settlement_pending', 'Reopen the task before moving it.')
    const next =
      input.projectId === undefined
        ? locked.workspace
        : await moveWorkspace(scope, locked, input.projectId)
    const newSettlement = input.settled === true && !locked.projectOrganization?.settledAt
    const settlementActions =
      newSettlement && next?.projectId
        ? ((await requireProject(scope, next.projectId)).settings.actions?.filter(
            (action) => action.runOnSettle,
          ) ?? [])
        : (locked.projectSettlementActions ?? [])
    const organization = {
      ...locked.projectOrganization,
      revision: revision + 1,
      ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
      ...(input.order !== undefined ? { order: input.order ?? undefined } : {}),
      ...(input.settled === undefined
        ? {}
        : {
            settledAt: input.settled ? (locked.projectOrganization?.settledAt ?? new Date()) : null,
            ...(newSettlement
              ? {
                  settlementStatus: settlementActions.length
                    ? ('pending' as const)
                    : ('ready' as const),
                }
              : !input.settled
                ? { settlementStatus: 'ready' as const }
                : {}),
          }),
      ...(input.snoozedUntil === undefined
        ? {}
        : {
            snoozedAt: input.snoozedUntil ? new Date() : null,
            snoozedUntil: input.snoozedUntil ? new Date(input.snoozedUntil) : null,
          }),
    }
    const moved = input.projectId !== undefined && locked.workspace?.projectId !== next?.projectId
    const result = await agentConversations().findOneAndUpdate(
      {
        ...filter,
        'runtimeOperation.token': token,
        'runtimeOperation.expiresAt': { $gt: new Date() },
      },
      {
        $set: {
          projectOrganization: organization,
          ...(next ? { workspace: next } : {}),
          ...(newSettlement ? { projectSettlementActions: settlementActions } : {}),
        },
        ...(moved && locked.workspace
          ? { $push: { workspaceHistory: { workspace: locked.workspace, movedAt: new Date() } } }
          : {}),
        $unset: {
          runtimeOperation: '',
          ...(input.settled === false ? { projectSettlementActions: '' } : {}),
        },
      },
      { returnDocument: 'after' },
    )

    if (!result)
      throw new AppError(409, 'task_conflict', 'The task changed. Refresh and try again.')
    if (input.settled && result.projectOrganization?.settlementStatus === 'failed') {
      await agentConversations().updateOne(
        { ...filter, 'projectOrganization.revision': organization.revision },
        { $set: { 'projectOrganization.settlementStatus': 'pending' } },
      )
      result.projectOrganization.settlementStatus = 'pending'
    }

    return { workspace: result.workspace, projectOrganization: result.projectOrganization }
  } finally {
    release()
    await agentConversations().updateOne(
      { ...filter, 'runtimeOperation.token': token },
      { $unset: { runtimeOperation: '' } },
    )
  }
}

export { sweepSettlements } from './settlements'
