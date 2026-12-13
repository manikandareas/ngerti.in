import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import { activeRunForSession } from '../run-admission'
import { assertNativeTaskIdle } from './task-idle'
import type { ProjectScope } from './host'
import type { AgentConversation } from '../db/shared'
import type { TaskCheckout } from './task-binding'

export type CheckoutLease = ProjectScope & {
  _id: string
  checkout: TaskCheckout
  operationId: string
  purpose: 'run' | 'mutation'
  token: string
  state: 'held' | 'settling' | 'unknown'
  expiresAt: Date
  createdAt: Date
}
const leases = () => db().collection<CheckoutLease>('agent_project_checkout_leases')
const admission = () =>
  db().collection<{ _id: string; version: number }>('agent_project_checkout_admission')
const hostFilter = (checkout: TaskCheckout) => ({
  'checkout.computer.ownerId': checkout.computer.ownerId,
  'checkout.computer.deviceId': checkout.computer.deviceId,
})

function overlaps(one: TaskCheckout, two: TaskCheckout) {
  const a = one.repositoryRoot ?? one.path
  const b = two.repositoryRoot ?? two.path

  return (
    a === b || a.startsWith(b === '/' ? '/' : b + '/') || b.startsWith(a === '/' ? '/' : a + '/')
  )
}
export async function workspaceMutationStatus(scope: ProjectScope, sessionId: string) {
  const row = await leases().findOne({
    ...scope,
    'checkout.sessionId': sessionId,
    purpose: 'mutation',
  })

  return row && !(await reconcileLease(row))
    ? { operationId: row.operationId, state: row.state, expiresAt: row.expiresAt }
    : null
}
export async function releaseConfirmedMutationLease(scope: ProjectScope, operationId: string) {
  await leases().deleteMany({ ...scope, operationId, purpose: 'mutation' })
}
export async function hasCheckoutMutationLease(checkout: TaskCheckout) {
  const rows = await leases()
    .find({ ...hostFilter(checkout), purpose: 'mutation' })
    .toArray()

  for (const row of rows)
    if (overlaps(checkout, row.checkout) && !(await reconcileLease(row))) return true

  return false
}
const leaseDuration = 90_000

export const checkoutKey = (checkout: TaskCheckout) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        checkout.computer.ownerId,
        checkout.computer.deviceId,
        checkout.repositoryRoot ?? checkout.path,
      ]),
    )
    .digest('hex')

export async function canRecoverProjectRunLease(
  scope: ProjectScope,
  checkout: TaskCheckout,
  streamId: string,
) {
  const held = await leases().findOne({
    _id: checkoutKey(checkout),
    ...scope,
    purpose: 'run',
    operationId: streamId,
    'checkout.sessionId': checkout.sessionId,
  })

  return !held || held.expiresAt <= new Date()
}

async function reconcileLease(lease: CheckoutLease) {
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
    const { rewindFinished } = await import('./history')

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
    const { reconcileObservedProjectRuns } = await import('./runtime-project-runs')

    await reconcileObservedProjectRuns(scope, lease.checkout.sessionId)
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
        streamId: lease.operationId,
        state: { $in: ['capturing', 'awaiting_end', 'pending'] },
      },
      { $set: { state: 'unavailable', reason: 'run_interrupted', updatedAt: new Date() } },
    )

  return true
}

/** Pre-admission for shared workspace queues. Authoritative acquisition still
 * happens at the existing Run boundary, so a racing holder cannot dispatch. */
export async function workspaceQueueBlocked(task: AgentConversation | null) {
  const binding = task?.workspace

  if (!task || !binding?.computer) return false
  if (binding.projectId && task.teamId) {
    if (task.archivedAt || task.projectRecoveryId) return true
    const { requireProject } = await import('./store')
    const project = await requireProject(
      { teamId: task.teamId, ownerId: task.userId },
      binding.projectId,
    )

    if (project.archivedAt || project.unregisteredAt) return true
  }
  if (binding.state && binding.state !== 'ready') return true
  if (binding.projectId && binding.workspaceId) {
    const row = await db()
      .collection('agent_project_workspaces')
      .findOne(
        {
          _id: binding.workspaceId as never,
          projectId: binding.projectId,
          ownerId: task.userId,
          teamId: task.teamId,
        },
        { projection: { retention: 1 } },
      )

    if (!row || row.retention) return true
  }
  const checkout: TaskCheckout = {
    path: binding.path,
    repositoryRoot: null,
    computer: binding.computer,
    runtimeId: task.runtimeId ?? binding.runtimeId,
    sessionId: task.sessionId,
  }

  for (const lease of await leases().find(hostFilter(checkout)).toArray())
    if (overlaps(checkout, lease.checkout) && !(await reconcileLease(lease))) return true

  return false
}

export async function acquireCheckoutLease(
  scope: ProjectScope,
  checkout: TaskCheckout,
  purpose: CheckoutLease['purpose'],
  operationId: string,
  signal?: AbortSignal,
  options: { recoverRun?: boolean; waitForSettlement?: boolean } = {},
) {
  const _id = checkoutKey(checkout)
  const token = randomUUID()
  const deadline = Date.now() + 35_000
  const hostId = createHash('sha256')
    .update(JSON.stringify([checkout.computer.ownerId, checkout.computer.deviceId]))
    .digest('hex')

  // Serialize only the admission transaction, not the work on separate worktrees.
  try {
    await admission().updateOne({ _id: hostId }, { $setOnInsert: { version: 0 } }, { upsert: true })
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error
  }
  let claimed = false
  let recovered = false

  do {
    signal?.throwIfAborted()
    let current: CheckoutLease | undefined

    await withTransaction(async (session) => {
      signal?.throwIfAborted()
      claimed = false
      recovered = false
      await admission().updateOne({ _id: hostId }, { $inc: { version: 1 } }, { session })
      const now = new Date()
      const lease: CheckoutLease = {
        _id,
        ...scope,
        checkout,
        purpose,
        operationId,
        token,
        state: 'held',
        createdAt: now,
        expiresAt: new Date(Date.now() + leaseDuration),
      }
      const rows = await leases().find(hostFilter(checkout), { session }).toArray()
      const conflicts = rows.filter((row) => overlaps(checkout, row.checkout))

      current = conflicts[0]
      if (!current) {
        await leases().insertOne(lease, { session })
        claimed = true
      } else if (
        conflicts.length === 1 &&
        current._id === _id &&
        current.purpose === purpose &&
        (purpose === 'mutation' ||
          (options.recoverRun &&
            current.checkout.runtimeId === checkout.runtimeId &&
            current.checkout.workspaceId === checkout.workspaceId &&
            current.checkout.path === checkout.path)) &&
        current.operationId === operationId &&
        current.ownerId === scope.ownerId &&
        current.teamId === scope.teamId &&
        current.checkout.sessionId === checkout.sessionId &&
        current.expiresAt <= now
      ) {
        // Only the same mutation may read/reconcile its durable receipt.
        const changed = await leases().updateOne(
          { _id, token: current.token, expiresAt: { $lte: now } },
          { $set: { token, state: 'held', expiresAt: lease.expiresAt } },
          { session },
        )

        claimed = Boolean(changed.modifiedCount)
        recovered = claimed
      }
    })
    if (claimed) break
    if (!current || (!options.recoverRun && (await reconcileLease(current)))) continue
    if (
      options.waitForSettlement === false ||
      current.state !== 'settling' ||
      Date.now() >= deadline
    )
      throw new AppError(
        409,
        'project_checkout_busy',
        'Another task or operation owns this checkout. Wait for it or choose a separate worktree.',
      )
    await sleep(500, undefined, { signal })
  } while (!claimed)
  const filter = { _id, token }
  const heartbeat = setInterval(() => {
    void leases()
      .updateOne(filter, { $set: { expiresAt: new Date(Date.now() + leaseDuration) } })
      .catch(() => {})
  }, 10_000)

  heartbeat.unref()

  return {
    recovered,
    async assertHeld() {
      if (
        !(await leases().findOne(
          { ...filter, expiresAt: { $gt: new Date() } },
          { projection: { _id: 1 } },
        ))
      )
        throw new AppError(
          409,
          'project_checkout_lease_lost',
          'Checkout ownership was lost. Retry after reconciliation.',
        )
    },
    async settling() {
      await leases().updateOne(filter, { $set: { state: 'settling' } })
    },
    async release() {
      clearInterval(heartbeat)
      await leases().deleteOne(filter)
    },
    async unknown() {
      clearInterval(heartbeat)
      await leases().updateOne(filter, { $set: { state: 'unknown', expiresAt: new Date() } })
    },
  }
}
