import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import type { ProjectScope } from './host'
import type { AgentConversation } from '../db/shared'
import type { TaskCheckout } from './task-binding'

import {
  leases,
  hostFilter,
  overlaps,
  checkoutKey,
  admission,
  leaseDuration,
} from './checkout-lease-store'
import type { CheckoutLease } from './checkout-lease-store'
import { reconcileLease } from './checkout-lease-recovery'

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
export async function hasCheckoutMutationLease(checkout: TaskCheckout) {
  const rows = await leases()
    .find({ ...hostFilter(checkout), purpose: 'mutation' })
    .toArray()

  for (const row of rows)
    if (overlaps(checkout, row.checkout) && !(await reconcileLease(row))) return true

  return false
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

export {
  releaseConfirmedMutationLease,
  checkoutKey,
  canRecoverProjectRunLease,
} from './checkout-lease-store'
export type { CheckoutLease } from './checkout-lease-store'
export { bindProjectRunRecovery } from './checkout-lease-recovery'
