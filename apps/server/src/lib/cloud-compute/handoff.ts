import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { blockWaitingRoutine } from '@/lib/cloud-admin/routine-block'
import { authorize, sameSeat, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { managedCatalog, managedRuntime } from '@/lib/managed-ai/catalog'
import { binding, checkRoutine } from '@/lib/metering/binding'
import { requireManagedCredit } from '@/lib/metering/holds'

import { pendingBot } from './channels'
import { generationOf } from './progress'
import { operations, parked, waiting } from './store'

import type { Operation } from './store'
import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

async function activate(tx: Transaction, row: Operation, machine: Allocation) {
  const { targetId, selectionId, chiefRevision, teamId, userId, messageId } = row

  if (!targetId || !selectionId || !messageId) throw stale()
  const changed = await updateConversationSettings(
    {
      sessionId: targetId,
      teamId,
      userId,
      ...(chiefRevision === undefined
        ? { isChiefOfStaff: { $ne: true } }
        : {
            isChiefOfStaff: true,
            chiefPrivate: true,
            chiefRevision,
            botOnboarding: 'pending' as const,
          }),
      'managedOffer.selectionId': selectionId,
      runtimeId: { $exists: false },
      providerConnectionId: { $exists: false },
    },
    {
      $set: {
        runtimeId: managedRuntime(machine),
        runtimeLabel: 'Private Computer',
        agentRuntime: 'pi',
        providerConnectionId: row.connectionId,
        botOnboarding: 'completed',
        managedFirstPost: { selectionId, id: messageId },
      },
      $unset: { managedOffer: '', firstBotGreeting: '' },
    },
    { actorId: userId, via: 'placement' },
    tx.session,
  )

  if (!changed.matchedCount) throw stale()
}

async function validateBinding(
  tx: Transaction,
  row: Operation,
  machine: Allocation,
  commit: boolean,
) {
  if (!row.targetId) throw stale()
  if (row.selectionId && (await pendingBot(tx, row))) {
    if (!commit) return
    await activate(tx, row, machine)
  }
  const revision = digest(await binding(tx, machine, row.targetId, row.channelId))

  if (row.bindingRevision && revision !== row.bindingRevision) throw stale()
  if (row.trigger) {
    const trigger = await checkRoutine(tx, row, row.targetId, row.trigger.id, row.streamId)

    if (trigger.revision !== row.trigger.revision) throw stale()
  }

  return revision
}

function checkMachine(tx: Transaction, row: Operation, machine: Allocation) {
  if (
    machine.revision !== row.revision ||
    machine.version !== row.version ||
    machine.hardStop <= tx.now ||
    machine.quarantinedAt ||
    machine.cleanupAfter ||
    machine.desired !== 'running' ||
    row.deadline <= tx.now
  )
    throw stale()
}

export async function checkRequest(
  tx: Transaction,
  row: Operation,
  machine: Allocation,
  commit = false,
) {
  const { seat, period, noticeRevision } = await authorize(
    tx,
    row,
    row.revision,
    row.source === 'manual' ? 'none' : 'cloud',
  )

  checkMachine(tx, row, machine)
  const offer = managedCatalog(seat)

  if (
    !sameSeat(row, seat) ||
    !sameSeat(machine, seat) ||
    machine.periodId !== period._id ||
    offer?.version !== row.version ||
    offer.connectionId !== row.connectionId
  )
    throw stale()
  if (row.source === 'manual') return
  if (
    noticeRevision !== row.noticeRevision ||
    machine.noticeRevision !== row.noticeRevision ||
    machine.modelPayer !== 'cloud'
  )
    throw stale()
  await requireManagedCredit(tx, period)

  return validateBinding(tx, row, machine, commit)
}

export async function failWaiting(tx: Transaction, row: Operation, reason: string) {
  const opts = { session: tx.session }
  const canceled = row.state === 'cancel_requested'
  const result = await operations().updateOne(
    { _id: row._id, state: row.state, runId: { $exists: false } },
    {
      $set: {
        state: canceled ? 'canceled' : 'failed',
        changedAt: tx.now,
        ...(!canceled ? { reason } : {}),
      },
      $unset: { dispatching: '' },
    },
    opts,
  )

  if (!result.modifiedCount) return
  if (!canceled && row.source === 'routine') await blockWaitingRoutine(tx, row, reason)
  await parked().deleteOne({ _id: row._id }, opts)
}

// The outbox uses this before sending a create and again before accepting a
// join. A cancelled or replaced Chief must never justify a speculative wake.
export async function hasDemand(tx: Transaction, machine: Allocation) {
  if (!machine.version) return true
  const items = await operations()
    .find({ ...generationOf(machine), state: { $in: waiting } }, { session: tx.session })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  for (const row of items) {
    try {
      await checkRequest(tx, row, machine)

      return true
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      await failWaiting(tx, row, row.selectionId ? 'chief_changed' : error.code)
    }
  }

  return false
}

export function handoff(id: string) {
  return cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const row = await operations().findOne(
      { _id: id, state: 'queued', dispatching: { $ne: true } },
      opts,
    )

    if (!row?.targetId) return
    const { userId, teamId, targetId: sessionId, allocationId, generation } = row
    const machine = await cloudStore().allocations.findOne(
      { _id: allocationId, generation, live: true, state: 'ready' },
      opts,
    )

    if (!machine) return
    const pending = await parked().findOne({ _id: id, userId, teamId, targetId: sessionId }, opts)

    if (!pending || !sameSeat(pending, row)) throw stale()
    const revision = await checkRequest(tx, row, machine, true)
    const target = await agentConversations().findOne({ userId, teamId, sessionId }, opts)

    if (target?.runtimeId !== managedRuntime(machine)) throw stale()
    await operations().updateOne(
      { _id: id },
      {
        $set: {
          bindingRevision: revision,
          dispatching: true,
          dispatchedAt: tx.now,
          changedAt: tx.now,
        },
      },
      opts,
    )

    return { row, pending, target }
  })
}
