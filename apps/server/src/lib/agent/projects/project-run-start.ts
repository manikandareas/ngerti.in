import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { acquireCheckoutLease } from './checkout-leases'
import { captureProjectSnapshot } from './snapshots'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { ProjectSnapshot } from './snapshots'
import { nativeProjectRunKey, runId, projectRuns, checkpointRef } from './project-run-store'
import type { RepositoryCheckpoint } from './project-run-store'

import { checkoutRunHandle } from './project-run-handle'
import type { CaptureOptions } from './project-run-handle'

export async function beginCheckoutRun(
  scope: ProjectScope,
  checkout: TaskCheckout,
  streamId: string,
  signal?: AbortSignal,
  capture = captureProjectSnapshot,
  options: CaptureOptions = {},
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

  return checkoutRunHandle({
    scope,
    checkout,
    streamId,
    options,
    lease,
    filter,
    baseline,
    repositoryCaptures,
    capture,
  })
}
