import { createHash } from 'node:crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { operationStatus } from './operations'
import { repositoryPath } from './contracts'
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
export const restores = () => db().collection<RestorePreview>('agent_project_restores')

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
export function requireComplete(snapshot: ProjectSnapshot | undefined): ProjectSnapshot {
  if (!snapshot?.head || !snapshot.indexTree)
    throw new AppError(
      409,
      'project_checkpoint_unavailable',
      'A complete Git checkpoint and staging tree are required.',
    )

  return snapshot
}
export async function priorOperation(scope: ProjectScope, operationId: string) {
  return operationStatus(scope, operationId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'project_operation_missing') return null
    throw error
  })
}
