import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { selectCheckoutRepository } from './repositories'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { ProjectSnapshot } from './snapshots'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

export type NativeProjectExecution = { sessionId: string; epoch: string; executionId: string }
export const nativeProjectExecution = (
  nativeSessionId: string | undefined,
  snapshot: SessionExecutionState | undefined,
): NativeProjectExecution | undefined =>
  nativeSessionId && snapshot?.epoch && snapshot.execution?.id
    ? { sessionId: nativeSessionId, epoch: snapshot.epoch, executionId: snapshot.execution.id }
    : undefined
export const nativeProjectRunKey = (
  scope: ProjectScope,
  checkout: TaskCheckout,
  native: NativeProjectExecution,
) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        'runtime-execution',
        scope.teamId,
        scope.ownerId,
        checkout.sessionId,
        checkout.runtimeId,
        native.sessionId,
        native.epoch,
        native.executionId,
      ]),
    )
    .digest('hex')

export type ProjectRun = ProjectScope & {
  _id: string
  sessionId: string
  streamId: string
  promptMessageId?: string
  checkout: TaskCheckout
  origin?: 'runtime' | 'interactive'
  baselineKind?: 'before_prompt' | 'observed'
  endKind?: 'observed' | 'recovered_observed'
  nativeSessionId?: string
  nativeExecution?: NativeProjectExecution
  nativeKey?: string
  observedStreams?: string[]
  captureToken?: string
  reconcileCheckedAt?: Date
  outputRecoveryCheckedAt?: Date
  outputRecoverySettled?: boolean
  state: 'capturing' | 'awaiting_end' | 'pending' | 'ready' | 'partial' | 'unavailable' | 'failed'
  reason?: string
  baseline?: ProjectSnapshot
  end?: ProjectSnapshot
  repositories?: RepositoryCheckpoint[]
  createdAt: Date
  updatedAt: Date
}
export type RepositoryCheckpoint = {
  relativePath: string
  state: 'awaiting_end' | 'ready' | 'failed' | 'pending' | 'unavailable'
  reason?: string
  baseline?: ProjectSnapshot
  end?: ProjectSnapshot
}
export const projectRuns = () => db().collection<ProjectRun>('agent_project_runs')
export const runId = (scope: ProjectScope, sessionId: string, streamId: string) =>
  createHash('sha256')
    .update(JSON.stringify([scope.teamId, scope.ownerId, sessionId, streamId]))
    .digest('hex')
export const checkpointRef = (id: string, stage: 'start' | 'end') =>
  'refs/ngertiin/checkpoints/' + id + '/' + stage

export async function requireProjectRun(scope: ProjectScope, sessionId: string, id: string) {
  const row = await projectRuns().findOne({ _id: id, ...scope, sessionId })

  if (!row) throw new AppError(404, 'project_run_missing', 'Workspace run not found.')

  return row
}

/** Read the exact historical repository checkpoint; a partial run never falls back to another repository. */
export function runRepositoryCheckpoint(row: ProjectRun, relativePath?: string) {
  const checkout = selectCheckoutRepository(row.checkout, relativePath)
  const checkpoint = row.checkout.repositories?.length
    ? row.repositories?.find((repo) => repo.relativePath === relativePath)
    : row

  if (
    !['ready', 'partial'].includes(row.state) ||
    checkpoint?.state !== 'ready' ||
    !checkpoint.baseline ||
    !checkpoint.end
  )
    throw new AppError(
      409,
      'project_checkpoint_unavailable',
      'This repository has no confirmed run checkpoint.',
    )

  return { checkout, baseline: checkpoint.baseline, end: checkpoint.end }
}
