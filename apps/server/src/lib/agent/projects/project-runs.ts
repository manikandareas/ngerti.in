import { createHash, randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { trackAgentProducer } from '../producer-drain'
import { acquireCheckoutLease } from './checkout-leases'
import { captureProjectSnapshot } from './snapshots'
import { validateTaskWorkspace } from './task-binding'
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
type RepositoryCheckpoint = {
  relativePath: string
  state: 'awaiting_end' | 'ready' | 'failed' | 'pending' | 'unavailable'
  reason?: string
  baseline?: ProjectSnapshot
  end?: ProjectSnapshot
}
export const projectRuns = () => db().collection<ProjectRun>('agent_project_runs')
const runId = (scope: ProjectScope, sessionId: string, streamId: string) =>
  createHash('sha256')
    .update(JSON.stringify([scope.teamId, scope.ownerId, sessionId, streamId]))
    .digest('hex')
const checkpointRef = (id: string, stage: 'start' | 'end') =>
  'refs/ngertiin/checkpoints/' + id + '/' + stage

export async function beginProjectRun(
  scope: ProjectScope,
  sessionId: string,
  runtimeId: string | undefined,
  streamId: string,
  signal?: AbortSignal,
  promptMessageId?: string,
) {
  const checkout = await validateTaskWorkspace(scope, sessionId, runtimeId)

  return checkout
    ? beginCheckoutRun(scope, checkout, streamId, signal, captureProjectSnapshot, {
        promptMessageId,
      })
    : undefined
}

export async function beginCheckoutRun(
  scope: ProjectScope,
  checkout: TaskCheckout,
  streamId: string,
  signal?: AbortSignal,
  capture = captureProjectSnapshot,
  options: {
    origin?: 'runtime'
    native?: NativeProjectExecution
    nativeSessionId?: string
    promptMessageId?: string
    existing?: ProjectRun
    stillActive?: () => boolean | Promise<boolean>
    recoveredEnd?: boolean
    verifyEnd?: () => Promise<boolean>
  } = {},
) {
  const sessionId = checkout.sessionId
  const originalStreamId = options.existing?.streamId ?? streamId
  const nativeKey = options.native
    ? nativeProjectRunKey(scope, checkout, options.native)
    : undefined
  const lease = await acquireCheckoutLease(scope, checkout, 'run', originalStreamId, signal, {
    recoverRun: Boolean(options.existing),
    waitForSettlement: !options.origin,
  })
  const _id = options.existing?._id ?? nativeKey ?? runId(scope, sessionId, streamId)
  const identityFilter = { _id, ...scope, sessionId }
  const captureToken = randomUUID()
  const filter = { ...identityFilter, captureToken }
  let baseline: ProjectSnapshot | undefined
  let repositoryCaptures: RepositoryCheckpoint[] | undefined

  try {
    const now = new Date()

    if (options.existing) {
      const row = await projectRuns().findOneAndUpdate(
        { ...identityFilter, nativeKey, state: { $in: ['capturing', 'awaiting_end', 'pending'] } },
        { $set: { captureToken } },
        { returnDocument: 'after' },
      )

      if (!row)
        throw new AppError(
          409,
          'project_run_conflict',
          'This runtime execution no longer has a recoverable checkpoint.',
        )
      baseline = row.baseline
      repositoryCaptures = row.repositories
      await projectRuns().updateOne(filter, {
        $set: {
          state:
            baseline || repositoryCaptures?.some((repo) => repo.baseline)
              ? 'awaiting_end'
              : 'unavailable',
          updatedAt: now,
          ...(!baseline && !repositoryCaptures?.some((repo) => repo.baseline)
            ? { reason: 'runtime_baseline_missing' }
            : {}),
        },
        $addToSet: { observedStreams: streamId },
      })
    } else {
      const row = await projectRuns().findOneAndUpdate(
        identityFilter,
        {
          $setOnInsert: {
            _id,
            ...scope,
            sessionId,
            streamId,
            ...(options.promptMessageId ? { promptMessageId: options.promptMessageId } : {}),
            checkout,
            captureToken,
            origin: options.origin ?? 'interactive',
            baselineKind: options.origin ? 'observed' : 'before_prompt',
            ...(options.nativeSessionId ? { nativeSessionId: options.nativeSessionId } : {}),
            ...(options.native && nativeKey
              ? { nativeExecution: options.native, nativeKey, observedStreams: [streamId] }
              : {}),
            state: 'capturing',
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, returnDocument: 'after' },
      )

      if (!row || row.captureToken !== captureToken || row.state !== 'capturing')
        throw new AppError(409, 'project_run_conflict', 'This run already has a workspace receipt.')
      if (options.stillActive && !(await options.stillActive())) {
        await projectRuns().updateOne(filter, {
          $set: { state: 'unavailable', reason: 'runtime_baseline_late', updatedAt: new Date() },
        })
      } else if (checkout.repositories?.length) {
        repositoryCaptures = await Promise.all(
          checkout.repositories.map(async (repo): Promise<RepositoryCheckpoint> => {
            try {
              await lease.assertHeld()

              return {
                relativePath: repo.relativePath,
                state: 'awaiting_end',
                baseline: await capture(
                  scope,
                  checkout.computer,
                  repo.path,
                  checkpointRef(_id, 'start'),
                ),
              }
            } catch {
              return { relativePath: repo.relativePath, state: 'failed', reason: 'baseline_failed' }
            }
          }),
        )
        const any = repositoryCaptures.some((repo) => repo.baseline)

        await projectRuns().updateOne(filter, {
          $set: {
            state: any ? 'awaiting_end' : 'failed',
            repositories: repositoryCaptures,
            updatedAt: new Date(),
            ...(!any ? { reason: 'baseline_failed' } : {}),
          },
        })
      } else if (checkout.repositoryRoot === checkout.path) {
        try {
          await lease.assertHeld()
          baseline = await capture(
            scope,
            checkout.computer,
            checkout.path,
            checkpointRef(_id, 'start'),
          )
        } catch {
          await projectRuns().updateOne(filter, {
            $set: { state: 'failed', reason: 'baseline_failed', updatedAt: new Date() },
          })
        }
        if (baseline)
          await projectRuns().updateOne(filter, {
            $set: { state: 'awaiting_end', baseline, updatedAt: new Date() },
          })
      } else {
        await projectRuns().updateOne(filter, {
          $set: {
            state: 'unavailable',
            reason: checkout.repositoryRoot ? 'project_subfolder' : 'not_git_repository',
            updatedAt: new Date(),
          },
        })
      }
      if (
        options.stillActive &&
        !(await options.stillActive()) &&
        (baseline || repositoryCaptures?.some((repo) => repo.baseline))
      ) {
        baseline = undefined
        repositoryCaptures = undefined
        await projectRuns().updateOne(filter, {
          $set: { state: 'unavailable', reason: 'runtime_baseline_late', updatedAt: new Date() },
          $unset: { baseline: '', repositories: '' },
        })
      }
    }
  } catch (error) {
    await lease.release()
    throw error
  }
  let nativeSessionId = options.nativeSessionId
  let nativeBound = Boolean(options.native)
  let bindingWrites = Promise.resolve()

  return {
    async beforePrompt(session?: string) {
      await lease.assertHeld()
      if (session) {
        nativeSessionId = session
        await projectRuns().updateOne(filter, {
          $set: { nativeSessionId: session, updatedAt: new Date() },
        })
      }
    },
    observeRuntime(snapshot: SessionExecutionState) {
      if (nativeBound || snapshot.execution?.state !== 'active') return
      const native = nativeProjectExecution(nativeSessionId, snapshot)

      if (!native) return
      nativeBound = true
      bindingWrites = bindingWrites
        .then(async () => {
          await projectRuns().updateOne(filter, {
            $set: {
              nativeExecution: native,
              nativeKey: nativeProjectRunKey(scope, checkout, native),
              updatedAt: new Date(),
            },
          })
        })
        .catch((error) =>
          logError('agent.project_checkpoint.native_identity_failed', error, {
            session_id: sessionId,
            stream_id: streamId,
          }),
        )
    },
    async finished(result: { unsent?: true }) {
      await bindingWrites
      if (result.unsent) {
        try {
          await projectRuns().updateOne(filter, {
            $set: {
              state: 'unavailable',
              reason: 'not_sent',
              updatedAt: new Date(),
              ...(repositoryCaptures
                ? {
                    repositories: repositoryCaptures.map((repo) => ({
                      ...repo,
                      state: 'unavailable' as const,
                      reason: 'not_sent',
                    })),
                  }
                : {}),
            },
          })
        } finally {
          await lease.release()
        }

        return
      }
      if (!baseline && !repositoryCaptures?.some((repo) => repo.baseline)) {
        await lease.release()

        return
      }
      // Chat completion does not depend on snapshot success. The checkout stays
      // leased until the detached settlement has either captured or failed.
      try {
        await lease.assertHeld()
        await lease.settling()
        const held = await projectRuns().updateOne(filter, {
          $set: {
            state: 'capturing',
            updatedAt: new Date(),
            endKind: options.recoveredEnd ? 'recovered_observed' : 'observed',
          },
        })

        if (!held.matchedCount) {
          await lease.release()

          return
        }
      } catch (error) {
        await lease.unknown().catch(() => {})
        throw error
      }
      void trackAgentProducer(async () => {
        let retainLease = false

        try {
          await lease.assertHeld()
          if (options.verifyEnd && !(await options.verifyEnd())) {
            retainLease = true
            await projectRuns().updateOne(filter, {
              $set: { state: 'pending', reason: 'native_end_unconfirmed', updatedAt: new Date() },
            })

            return
          }
          if (repositoryCaptures) {
            const settled = await Promise.all(
              repositoryCaptures.map(async (repo): Promise<RepositoryCheckpoint> => {
                if (!repo.baseline) return repo
                const target = checkout.repositories?.find(
                  (row) => row.relativePath === repo.relativePath,
                )

                try {
                  if (!target) throw new Error('Stored repository missing')
                  await lease.assertHeld()
                  const end = await capture(
                    scope,
                    checkout.computer,
                    target.path,
                    checkpointRef(_id, 'end'),
                  )

                  return { ...repo, state: 'ready', end }
                } catch {
                  return { ...repo, state: 'failed', reason: 'end_failed' }
                }
              }),
            )

            if (options.verifyEnd && !(await options.verifyEnd())) {
              retainLease = true
              await projectRuns().updateOne(filter, {
                $set: {
                  state: 'unavailable',
                  reason: 'runtime_end_changed',
                  updatedAt: new Date(),
                },
              })

              return
            }
            const ready = settled.filter((repo) => repo.state === 'ready').length

            await projectRuns().updateOne(filter, {
              $set: {
                state: ready === settled.length ? 'ready' : ready ? 'partial' : 'failed',
                repositories: settled,
                updatedAt: new Date(),
                ...(ready !== settled.length ? { reason: 'repository_checkpoint_failed' } : {}),
              },
              ...(ready === settled.length ? { $unset: { reason: '' } } : {}),
            })

            return
          }
          const end = await capture(
            scope,
            checkout.computer,
            checkout.path,
            checkpointRef(_id, 'end'),
          )

          if (options.verifyEnd && !(await options.verifyEnd())) {
            retainLease = true
            await projectRuns().updateOne(filter, {
              $set: { state: 'unavailable', reason: 'runtime_end_changed', updatedAt: new Date() },
            })

            return
          }
          await projectRuns().updateOne(filter, {
            $set: { state: 'ready', end, updatedAt: new Date() },
            $unset: { reason: '' },
          })
        } catch (error) {
          await projectRuns().updateOne(filter, {
            $set: { state: 'failed', reason: 'end_failed', updatedAt: new Date() },
          })
          logError('agent.project_checkpoint.end_failed', error, {
            session_id: sessionId,
            stream_id: streamId,
          })
        } finally {
          if (retainLease) await lease.unknown()
          else await lease.release()
        }
      }).catch((error) =>
        logError('agent.project_checkpoint.settlement_failed', error, {
          session_id: sessionId,
          stream_id: streamId,
        }),
      )
    },
    async interrupted() {
      await bindingWrites
      try {
        await projectRuns().updateOne(
          { ...filter, state: { $in: ['awaiting_end', 'capturing'] } },
          {
            $set: {
              state: 'pending',
              reason: 'native_unconfirmed',
              updatedAt: new Date(),
              ...(repositoryCaptures
                ? {
                    repositories: repositoryCaptures.map((repo) =>
                      repo.baseline
                        ? { ...repo, state: 'pending' as const, reason: 'native_unconfirmed' }
                        : repo,
                    ),
                  }
                : {}),
            },
          },
        )
      } finally {
        await lease.unknown()
      }
    },
  }
}

export async function listProjectRuns(scope: ProjectScope, sessionId: string, runId?: string) {
  // Recovery is best-effort and never hides the durable receipt if the
  // Computer or native status cannot be reached.
  if (!runId) {
    const { reconcileObservedProjectRuns } = await import('./runtime-project-runs')

    await reconcileObservedProjectRuns(scope, sessionId).catch((error) =>
      logError('agent.project_checkpoint.reconcile_list_failed', error, { session_id: sessionId }),
    )
  }
  const rows = await projectRuns()
    .find({ ...scope, sessionId, ...(runId ? { _id: runId } : {}) })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return rows.map((row) => ({
    id: row._id,
    streamId: row.streamId,
    workspaceId: row.checkout.workspaceId,
    path: row.checkout.path,
    state: row.state,
    reason: row.reason,
    origin: row.origin ?? 'interactive',
    baselineKind: row.baselineKind ?? 'before_prompt',
    endKind: row.endKind,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    baseline: row.baseline,
    end: row.end,
    repositories: row.repositories,
    attribution: 'observed_changes' as const,
  }))
}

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
