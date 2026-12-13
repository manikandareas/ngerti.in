import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { acquireCheckoutLease } from './checkout-leases'
import { assertSharedCheckoutIdle, runCheckoutMutation } from './checkout-mutation'
import { parseGitChanges, requireGitCheckout } from './git-read'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import { operationStatus } from './operations'
import { requireProjectRun, runRepositoryCheckpoint } from './project-runs'
import { repositoryPath } from './contracts'
import { restoreCheckpointCommand } from './restore-command'
import { captureProjectSnapshot, parseSnapshot } from './snapshots'
import { assertNoProjectTerminals } from './terminal-activity'
import { assertTaskIdle } from './task-idle'
import { requireProjectWorkspace } from './workspaces'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { ProjectSnapshot } from './snapshots'

const checkpoint = z.string().regex(/^[a-f0-9]{64}$/)

export const restorePreviewInput = z.discriminatedUnion('source', [
  z
    .object({
      source: z.literal('run'),
      runId: checkpoint,
      stage: z.enum(['start', 'end']),
      repository: repositoryPath.optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('backup'),
      restoreId: z.string().uuid(),
      repository: repositoryPath.optional(),
    })
    .strict(),
])
export const restoreInput = z.object({ restoreId: z.string().uuid() }).strict()
type RestorePreview = ProjectScope & {
  _id: string
  checkout: TaskCheckout
  before: ProjectSnapshot
  target: ProjectSnapshot
  backupRef: string
  createdAt: Date
}
const restores = () => db().collection<RestorePreview>('agent_project_restores')

export const restoreRef = (id: string, stage: string) =>
  'refs/ngertiin/checkpoints/' +
  createHash('sha256')
    .update(JSON.stringify([id, stage]))
    .digest('hex') +
  '/restore'
export const sameCheckout = (one: TaskCheckout, two: TaskCheckout) =>
  one.projectId === two.projectId &&
  one.workspaceId === two.workspaceId &&
  one.path === two.path &&
  one.repositoryRoot === two.repositoryRoot &&
  one.selectedRepository === two.selectedRepository &&
  (one.workspacePath ?? one.path) === (two.workspacePath ?? two.path) &&
  one.repositories?.find((row) => row.relativePath === one.selectedRepository)?.commonDir ===
    two.repositories?.find((row) => row.relativePath === two.selectedRepository)?.commonDir &&
  one.computer.ownerId === two.computer.ownerId &&
  one.computer.deviceId === two.computer.deviceId

async function requireManagedCheckout(scope: ProjectScope, sessionId: string, repository?: string) {
  const { task, checkout } = await requireGitCheckout(scope, sessionId, repository)
  const workspace =
    checkout.projectId && checkout.workspaceId
      ? await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId)
      : null

  if (
    !workspace?.managed ||
    workspace.selection.mode !== 'worktree' ||
    workspace.path !== (checkout.workspacePath ?? checkout.path)
  )
    throw new AppError(
      409,
      'project_restore_isolation_required',
      'Restore is available only in a managed, isolated worktree.',
    )

  return { checkout, task }
}
async function requirePreview(scope: ProjectScope, sessionId: string, id: string) {
  const row = await restores().findOne({ _id: id, ...scope, 'checkout.sessionId': sessionId })

  if (!row) throw new AppError(404, 'project_restore_missing', 'Restore preview not found.')

  return row
}
export function requireComplete(snapshot: ProjectSnapshot | undefined): ProjectSnapshot {
  if (!snapshot?.head || !snapshot.indexTree)
    throw new AppError(
      409,
      'project_checkpoint_unavailable',
      'A complete Git checkpoint and staging tree are required.',
    )

  return snapshot
}
async function priorOperation(scope: ProjectScope, operationId: string) {
  return operationStatus(scope, operationId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'project_operation_missing') return null
    throw error
  })
}

export async function previewProjectRestore(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof restorePreviewInput>,
) {
  const previous =
    input.source === 'backup' ? await requirePreview(scope, sessionId, input.restoreId) : undefined

  if (
    previous &&
    input.repository !== undefined &&
    previous.checkout.selectedRepository !== input.repository
  )
    throw new AppError(
      409,
      'project_repository_required',
      'Choose the recovery checkpoint for this repository.',
    )
  const { checkout, task } = await requireManagedCheckout(
    scope,
    sessionId,
    input.repository ?? previous?.checkout.selectedRepository,
  )
  const id = randomUUID()
  const lease = await acquireCheckoutLease(scope, checkout, 'mutation', id)

  try {
    await assertSharedCheckoutIdle(checkout, true)
    await assertTaskIdle(task)
    await assertNoProjectTerminals(checkout)
    let target: ProjectSnapshot

    if (input.source === 'run') {
      const run = await requireProjectRun(scope, sessionId, input.runId)

      if (
        (input.stage === 'start' && run.baselineKind === 'observed') ||
        (input.stage === 'end' &&
          (run.baselineKind === 'observed' || run.endKind === 'recovered_observed'))
      )
        throw new AppError(
          409,
          'project_checkpoint_review_only',
          'This checkpoint was observed after native execution began or recovered later. Review its changes instead of restoring it as a run boundary.',
        )
      const checkpoint = runRepositoryCheckpoint(run, input.repository)

      if (!sameCheckout(checkout, checkpoint.checkout))
        throw new AppError(
          409,
          'project_checkpoint_unavailable',
          'This run belongs to another or unavailable checkout.',
        )
      target = requireComplete(input.stage === 'start' ? checkpoint.baseline : checkpoint.end)
    } else {
      if (!previous)
        throw new AppError(404, 'project_restore_missing', 'Restore preview not found.')
      const operation = await priorOperation(scope, previous._id)

      if (
        !sameCheckout(checkout, previous.checkout) ||
        !operation ||
        !['succeeded', 'failed'].includes(operation.status)
      )
        throw new AppError(
          409,
          'project_checkpoint_unavailable',
          'This restore has no confirmed recovery checkpoint.',
        )
      const result = await runProjectCommand(
        scope,
        checkout.computer,
        `cd -- ${quote(checkout.path)} && git show -s --format='%H%n%ct%n%B' ${quote(previous.backupRef)}`,
      )

      if (result.exitCode)
        throw new AppError(
          409,
          'project_checkpoint_unavailable',
          'The recovery checkpoint is unavailable.',
        )
      target = requireComplete(parseSnapshot(result.stdout))
    }
    await lease.assertHeld()
    const before = requireComplete(
      await captureProjectSnapshot(
        scope,
        checkout.computer,
        checkout.path,
        restoreRef(id, 'preview'),
      ),
    )
    const result = await runProjectCommand(
      scope,
      checkout.computer,
      `cd -- ${quote(checkout.path)} && git diff --no-ext-diff --no-textconv --name-status -z -M ${quote(before.commit)} ${quote(target.commit)} --`,
    )

    if (result.exitCode)
      throw new AppError(
        409,
        'project_restore_preview_failed',
        'The checkout restore could not be previewed.',
      )
    const diff = parseGitChanges(result.stdout, '')

    await restores().insertOne({
      _id: id,
      ...scope,
      checkout,
      before,
      target,
      backupRef: restoreRef(id, 'backup'),
      createdAt: new Date(),
    })

    return {
      restoreId: id,
      files: diff.files.slice(0, 200),
      truncated: diff.truncated || diff.files.length > 200,
      stagingChanges: before.indexTree !== target.indexTree,
    }
  } finally {
    await lease.release()
  }
}

export async function restoreProjectCheckpoint(scope: ProjectScope, sessionId: string, id: string) {
  const row = await requirePreview(scope, sessionId, id)
  const { checkout, task } = await requireManagedCheckout(
    scope,
    sessionId,
    row.checkout.selectedRepository,
  )

  if (!sameCheckout(checkout, row.checkout))
    throw new AppError(409, 'project_workspace_changed', 'The task checkout changed.')
  try {
    await runCheckoutMutation(
      scope,
      checkout,
      id,
      'checkpoint_restore',
      JSON.stringify([checkout.path, row.before.commit, row.target.commit]),
      restoreCheckpointCommand(checkout.path, row.before, row.target, row.backupRef),
      async () => {
        if (Date.now() - row.createdAt.getTime() > 10 * 60_000)
          throw new AppError(
            409,
            'project_restore_expired',
            'Preview the restore again before confirming.',
          )
        await assertSharedCheckoutIdle(checkout, true)
        await assertTaskIdle(task)
        await assertNoProjectTerminals(checkout)
      },
    )

    return { ok: true, restoreId: id }
  } catch (error) {
    if (error instanceof AppError && error.code === 'project_operation_failed') {
      switch ((error.details as { exitCode?: number } | undefined)?.exitCode) {
        case 24:
          throw new AppError(
            409,
            'project_restore_stale',
            'The checkout or index changed. Preview the restore again.',
          )
        case 25:
          throw new AppError(
            409,
            'project_restore_collision',
            'Restore would overwrite an excluded or ignored file. Move it aside before retrying.',
          )
        case 26:
          throw new AppError(
            409,
            'project_restore_unsupported',
            'This checkout has Git index features or nested repositories that cannot be restored safely.',
          )
        case 27:
          throw new AppError(
            409,
            'project_restore_partial',
            'The restore may be partial. Review the checkout and use the saved recovery checkpoint.',
          )
        case undefined:
          break
      }
    }
    throw error
  }
}

export async function listProjectRestores(scope: ProjectScope, sessionId: string) {
  const rows = await restores()
    .find({ ...scope, 'checkout.sessionId': sessionId })
    .sort({ createdAt: -1 })
    .limit(30)
    .toArray()
  const records = await Promise.all(
    rows.map(async (row) => {
      const operation = await priorOperation(scope, row._id)

      return (
        operation && {
          id: row._id,
          createdAt: row.createdAt,
          status: operation.status,
          repository: row.checkout.selectedRepository,
          workspaceId: row.checkout.workspaceId,
          workspacePath: row.checkout.workspacePath ?? row.checkout.path,
        }
      )
    }),
  )

  return records.filter((record) => record !== null)
}
