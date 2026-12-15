import { db } from '@/lib/db'
import { agentConversations } from '../db/shared'
import { activeRunForSession } from '../run-admission'
import { assertNativeTaskIdle } from './task-idle'
import type { ProjectScope } from './host'

import { leases } from './checkout-lease-store'
import type { CheckoutLease } from './checkout-lease-store'

type ReconcileProjectRuns = (scope: ProjectScope, sessionId: string) => Promise<void>
let reconcileProjectRuns: ReconcileProjectRuns | undefined

/** Recovery may claim a new lease for the same run. Compose it at server startup
 * so low-level lease operations never load the agent or workspace launch modules. */
export function bindProjectRunRecovery(reconcile: ReconcileProjectRuns) {
  reconcileProjectRuns = reconcile
}

export async function reconcileLease(lease: CheckoutLease) {
  if (lease.expiresAt > new Date()) return false
  if (lease.purpose === 'run') return reconcileRun(lease)
  // A detached import may finish while its dialog is closed. Only its exact
  // persisted host receipt can release the abandoned mutation claim.
  const scope = { ownerId: lease.ownerId, teamId: lease.teamId }
  const { operationStatus, reconcileProjectOperation } = await import('./operations')
  const status = await operationStatus(scope, lease.operationId).catch(() => null)

  // The conversation transaction can commit just before the server dies.
  // An in-progress or compensating rewind keeps its checkout blocked.
  if (!status) {
    const { rewindFinished } = await import('./history-store')

    if (!(await rewindFinished(scope, lease.operationId, lease.checkout))) return false

    return !!(
      await leases().deleteOne({
        _id: lease._id,
        token: lease.token,
        expiresAt: { $lte: new Date() },
      })
    ).deletedCount
  }
  if ((status.kind !== 'file_import' || !status.background) && status.kind !== 'apply_attempt')
    return false
  const result =
    status.status === 'unknown'
      ? await reconcileProjectOperation(scope, lease.operationId).catch(() => null)
      : status

  if (result?.status !== 'succeeded' && result?.status !== 'failed') return false
  const removed = await leases().deleteOne({
    _id: lease._id,
    token: lease.token,
    expiresAt: { $lte: new Date() },
  })

  return Boolean(removed.deletedCount)
}

async function reconcileRun(lease: CheckoutLease) {
  if (lease.purpose !== 'run' || lease.expiresAt > new Date()) return false
  const task = await agentConversations().findOne({
    sessionId: lease.checkout.sessionId,
    teamId: lease.teamId,
    userId: lease.ownerId,
  })

  // An old host/session binding cannot be safely inferred from the task's new runtime.
  if (
    !task ||
    task.runtimeId !== lease.checkout.runtimeId ||
    task.workspace?.path !== lease.checkout.path
  )
    return false
  if (
    (await activeRunForSession(lease.ownerId, lease.checkout.sessionId))?.streamId ===
    lease.operationId
  )
    return false
  try {
    await assertNativeTaskIdle(task)
  } catch {
    return false
  }
  // Give an exact native execution a chance to settle before the next queued
  // turn changes its checkout. If no proof is available, retain the old fallback.
  const scope = { ownerId: lease.ownerId, teamId: lease.teamId }
  const native = await db()
    .collection('agent_project_runs')
    .findOne(
      {
        ...scope,
        sessionId: lease.checkout.sessionId,
        streamId: lease.operationId,
        nativeKey: { $exists: true },
        state: { $in: ['capturing', 'awaiting_end', 'pending'] },
      },
      { projection: { _id: 1 } },
    )

  if (native) {
    // Never discard native evidence before the recovery service is available.
    if (!reconcileProjectRuns) return false
    await reconcileProjectRuns(scope, lease.checkout.sessionId)
    const current = await leases().findOne({ _id: lease._id })

    if (!current) return true
    if (current.token !== lease.token) return false
  }
  const removed = await leases().deleteOne({
    _id: lease._id,
    token: lease.token,
    expiresAt: { $lte: new Date() },
  })

  if (!removed.deletedCount) return false
  // There was no confirmed end capture; do not manufacture one from a later checkout.
  await db()
    .collection('agent_project_runs')
    .updateOne(
      {
        ownerId: lease.ownerId,
        teamId: lease.teamId,
        sessionId: lease.checkout.sessionId,
        streamId: lease.operationId,
        state: { $in: ['capturing', 'awaiting_end', 'pending'] },
      },
      { $set: { state: 'unavailable', reason: 'run_interrupted', updatedAt: new Date() } },
    )

  return true
}
