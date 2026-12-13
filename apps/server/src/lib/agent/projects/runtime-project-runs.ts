import { createHash } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { captureProjectSnapshot } from './snapshots'
import { validateTaskWorkspace } from './task-binding'
import { beginCheckoutRun } from './project-run-start'
import {
  nativeProjectExecution,
  nativeProjectRunKey,
  projectRuns,
} from './project-run-store'
import type { TaskCheckout } from './task-binding'

import {
  currentTask,
  boundCheckout,
  pendingStates,
  sameCheckout,
  verifyExecution,
  matchesExecution,
} from './observed-execution'
import type { RuntimeProjectObservation, RuntimeProjectEnd } from './observed-execution'

async function unavailable(
  observation: RuntimeProjectObservation,
  checkout: TaskCheckout,
  streamId: string,
  reason: string,
) {
  const { scope, sessionId } = observation
  const native = nativeProjectExecution(observation.nativeSessionId, observation.snapshot)
  const nativeKey = native && nativeProjectRunKey(scope, checkout, native)
  const id =
    nativeKey ??
    createHash('sha256')
      .update(JSON.stringify([scope.teamId, scope.ownerId, sessionId, streamId]))
      .digest('hex')
  const now = new Date()

  await projectRuns()
    .updateOne(
      { _id: id, ...scope, sessionId },
      {
        $setOnInsert: {
          _id: id,
          ...scope,
          sessionId,
          streamId,
          checkout,
          origin: 'runtime',
          baselineKind: 'observed',
          state: 'unavailable',
          reason,
          ...(observation.nativeSessionId ? { nativeSessionId: observation.nativeSessionId } : {}),
          ...(nativeKey && native
            ? { nativeExecution: native, nativeKey, observedStreams: [streamId] }
            : {}),
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    )
    .catch((error) => {
      if ((error as { code?: number }).code !== 11000) throw error
    })
}

/** Runtime-owned turns are already executing by the time the observer sees them.
 * Capture an explicitly partial observation, or reuse the exact native execution's
 * existing baseline after reattachment. Never pretend late observation was pre-prompt. */
export async function beginObservedProjectRun(
  observation: RuntimeProjectObservation,
  streamId: string,
  stillActive: () => boolean,
) {
  const { scope, sessionId, runtimeId } = observation
  const task = await currentTask(observation)

  if (!task) return undefined
  let checkout: TaskCheckout | undefined

  try {
    checkout = await validateTaskWorkspace(scope, sessionId, runtimeId)
  } catch {
    await unavailable(observation, boundCheckout(task), streamId, 'runtime_checkout_unavailable')

    return undefined
  }
  if (!checkout) return undefined
  const native = nativeProjectExecution(observation.nativeSessionId, observation.snapshot)
  const nativeKey = native && nativeProjectRunKey(scope, checkout, native)
  const existing = nativeKey
    ? await projectRuns().findOne({ ...scope, sessionId, nativeKey })
    : null

  if (
    existing &&
    (!pendingStates.includes(existing.state) || !sameCheckout(existing.checkout, checkout))
  )
    return undefined
  // An active interactive owner may not have published its native identity yet.
  // Do not create a second receipt that would fence the real interactive baseline.
  const prior = existing
    ? null
    : await projectRuns().findOne({
        ...scope,
        sessionId,
        'checkout.path': checkout.path,
        state: { $in: pendingStates },
        nativeSessionId: observation.nativeSessionId,
        nativeKey: { $exists: false },
      })

  if (prior) return undefined
  let handle: Awaited<ReturnType<typeof beginCheckoutRun>>

  try {
    handle = await beginCheckoutRun(scope, checkout, streamId, undefined, captureProjectSnapshot, {
      origin: 'runtime',
      native,
      nativeSessionId: observation.nativeSessionId,
      existing: existing ?? undefined,
      stillActive: async () =>
        stillActive() &&
        (await verifyExecution(observation, checkout!, native, 'active')) &&
        stillActive(),
      recoveredEnd: Boolean(existing),
      verifyEnd: () => verifyExecution(observation, checkout!, native, 'finished'),
    })
  } catch (error) {
    if (!existing)
      await unavailable(
        observation,
        checkout,
        streamId,
        error instanceof AppError && error.code === 'project_checkout_busy'
          ? 'runtime_checkout_busy'
          : 'runtime_checkpoint_unavailable',
      )
    else if (!(
      error instanceof AppError &&
      ['project_checkout_busy', 'project_run_conflict'].includes(error.code)
    ))
      throw error

    return undefined
  }

  return {
    async finish(end: RuntimeProjectEnd) {
      const confirmed =
        end.complete &&
        end.observation.nativeSessionId === observation.nativeSessionId &&
        (!native || matchesExecution(end.observation, native, end.observation.snapshot, 'finished'))

      if (confirmed && (await verifyExecution(observation, checkout!, undefined, 'finished')))
        await handle.finished({})
      else await handle.interrupted()
    },
  }
}

export type { RuntimeProjectObservation, RuntimeProjectEnd } from './observed-execution'
export { reconcileObservedProjectRuns } from './project-run-recovery'
