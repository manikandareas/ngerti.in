import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { acquireCheckoutLease, canRecoverProjectRunLease } from './checkout-leases'
import { captureProjectSnapshot } from './snapshots'
import { validateTaskWorkspace } from './task-binding'
import { beginCheckoutRun } from './project-run-start'
import { projectRuns } from './project-run-store'
import type { ProjectScope } from './host'

import {
  pendingStates,
  currentTask,
  currentBinding,
  probe,
  idleForCheckpoint,
  sameCheckout,
  matchesExecution,
  verifyExecution,
} from './observed-execution'
import type { RuntimeProjectObservation } from './observed-execution'
import { reconcileProjectOutput, reconcileReadyProjectOutput } from './project-run-output'

/** A missing stream is not a terminal receipt. Only a current, exact runtime
 * execution identity permits delayed end capture. The resulting checkpoint
 * explicitly disclaims the unobserved gap and is not a restore-after-run target. */
export async function reconcileObservedProjectRuns(scope: ProjectScope, sessionId: string) {
  const rows = await projectRuns()
    .find({
      ...scope,
      sessionId,
      nativeKey: { $exists: true },
      state: { $in: pendingStates },
      $or: [{ state: 'pending' }, { updatedAt: { $lte: new Date(Date.now() - 90_000) } }],
      $and: [
        {
          $or: [
            { reconcileCheckedAt: { $exists: false } },
            { reconcileCheckedAt: { $lte: new Date(Date.now() - 10_000) } },
          ],
        },
      ],
    })
    .sort({ updatedAt: 1 })
    .limit(3)
    .toArray()

  for (const row of rows) {
    const native = row.nativeExecution

    if (!native || !(await canRecoverProjectRunLease(scope, row.checkout, row.streamId))) continue
    const claim = await projectRuns().updateOne(
      {
        _id: row._id,
        ...scope,
        state: { $in: pendingStates },
        $or: [
          { reconcileCheckedAt: { $exists: false } },
          { reconcileCheckedAt: { $lte: new Date(Date.now() - 10_000) } },
        ],
      },
      { $set: { reconcileCheckedAt: new Date() } },
    )

    if (!claim.modifiedCount) continue
    const observation: RuntimeProjectObservation = {
      scope,
      sessionId,
      runtimeId: row.checkout.runtimeId,
      nativeSessionId: native.sessionId,
    }
    const task = await currentTask(observation)

    if (!task || !currentBinding(task, row.checkout)) continue
    const snapshot = await probe(task)

    if (!snapshot || !idleForCheckpoint(snapshot)) continue
    try {
      const checkout = await validateTaskWorkspace(scope, sessionId, task.runtimeId)

      if (!checkout || !sameCheckout(checkout, row.checkout)) continue
      if (!matchesExecution(observation, native, snapshot, 'finished')) {
        // The current native execution proves idle, but not this recorded end.
        const lease = await acquireCheckoutLease(scope, checkout, 'run', row.streamId, undefined, {
          recoverRun: true,
          waitForSettlement: false,
        })

        try {
          await projectRuns().updateOne(
            { _id: row._id, ...scope, state: { $in: pendingStates } },
            {
              $set: {
                state: 'unavailable',
                reason: 'runtime_execution_changed',
                updatedAt: new Date(),
              },
            },
          )
        } finally {
          await lease.release()
        }
        continue
      }
      const handle = await beginCheckoutRun(
        scope,
        checkout,
        row.streamId,
        undefined,
        captureProjectSnapshot,
        {
          origin: 'runtime',
          native,
          nativeSessionId: native.sessionId,
          existing: row,
          recoveredEnd: true,
          verifyEnd: () => verifyExecution(observation, checkout, native, 'finished'),
        },
      )

      if (snapshot.phase === 'idle') await reconcileProjectOutput(row, task, native)
      await handle.finished({})
    } catch (error) {
      if (!(
        error instanceof AppError &&
        ['project_checkout_busy', 'project_run_conflict'].includes(error.code)
      ))
        logError('agent.project_checkpoint.reconcile_failed', error, {
          session_id: sessionId,
          stream_id: row.streamId,
        })
    }
  }
  await reconcileReadyProjectOutput(scope, sessionId)
}
