import { accountForUpdate, saveAccount } from '@/lib/billing/grants'
import { emit, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { disconnectRemovedMember } from '@/lib/entitlements/membership'
import { currentMember, sameSeat, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { isCloud } from '@/lib/instance/cloud'

import { closeHold, markPending } from './holds'

import type { Change } from '@/lib/billing/mutation'
import type { Allocation, Member, Run } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export async function stopRun(tx: Transaction, run: Run) {
  const { runs, holds } = cloudStore()
  const { session } = tx
  const stopped = await runs.updateOne(
    { _id: run._id, state: 'active', fence: run.fence },
    { $set: { state: 'stop_requested' } },
    { session },
  )

  if (!stopped.modifiedCount) return
  for await (const hold of holds.find(
    { runId: run._id, state: { $in: ['reserved', 'dispatching'] } },
    { session },
  )) {
    if (hold.state === 'reserved') await closeHold(tx, hold, { kind: 'released' })
    else await markPending(tx, hold)
  }
  await emit(tx, run, 'stop', run._id, run.generation)
}

async function cancelBeforeDispatch(tx: Transaction, allocation: Allocation) {
  const { session } = tx
  const { events, intervals, holds, allocations, fleet } = cloudStore()
  const canceled = await events.findOneAndUpdate(
    {
      target: allocation._id,
      generation: allocation.generation,
      state: 'queued',
      kind: { $in: ['provision', 'resume'] },
    },
    { $set: { state: 'done', receipt: 'canceled_before_dispatch' } },
    { session },
  )

  if (!canceled) return false
  const interval = await intervals.findOneAndUpdate(
    { allocationId: allocation._id, open: true },
    { $set: { open: false, stoppedAt: tx.now, customerSeconds: 0, supplierSeconds: 0 } },
    { session },
  )
  const hold =
    interval && (await holds.findOne({ _id: interval.holdId, state: 'reserved' }, { session }))

  if (!hold) throw unavailable()
  await closeHold(tx, hold, { kind: 'released' })
  if (canceled.kind === 'resume') {
    await allocations.updateOne(
      { _id: allocation._id },
      { $set: { state: 'paused', lastObservedAt: tx.now } },
      { session },
    )
  } else {
    await allocations.updateOne(
      { _id: allocation._id },
      { $set: { live: false, state: 'deleted', deleteReceipt: 'never_dispatched' } },
      { session },
    )
    const freed = await fleet.updateOne(
      { _id: 'personal', claimed: { $gt: 0 } },
      { $inc: { claimed: -1 } },
      { session },
    )

    if (!freed.modifiedCount) throw unavailable()
  }

  return true
}

export async function pauseAllocation(tx: Transaction, allocation: Allocation, cutoff = tx.now) {
  if (allocation.desired !== 'running') return
  const { allocations, intervals } = cloudStore()
  const { session, now } = tx
  const result = await allocations.updateOne(
    { _id: allocation._id, desired: 'running', generation: allocation.generation },
    { $set: { desired: 'paused', state: 'pausing' } },
    { session },
  )

  if (!result.modifiedCount) return
  if (await cancelBeforeDispatch(tx, allocation)) return
  await intervals.updateOne(
    { allocationId: allocation._id, open: true },
    { $min: { cutoff: cutoff < now ? cutoff : now } },
    { session },
  )
  await emit(tx, allocation, 'pause', allocation._id, allocation.generation)
}

export async function stopWork(tx: Transaction, { teamId, userId }: Member, periodId?: string) {
  const { runs, allocations } = cloudStore()
  const scope = { teamId, userId, ...(periodId ? { periodId } : {}) }
  const options = { session: tx.session }

  for await (const run of runs.find({ ...scope, state: 'active' }, options)) await stopRun(tx, run)
  const machine = await allocations.findOne({ ...scope, live: true }, options)

  if (machine) await pauseAllocation(tx, machine)
}

export function suspendAccount(change: Change, revision: number) {
  return mutate(change, 'suspend', [revision], async (tx) => {
    const account = await accountForUpdate(tx, change.teamId, revision)

    account.suspended = true
    await saveAccount(tx, account)
    if (account.seat) {
      await stopWork(tx, account.seat)
      await emit(tx, account.seat, 'revoked', account._id)
    }

    return { id: account._id, revision: account.revision }
  })
}

// The membership write wins immediately at all admission fences. This eagerly
// starts containment. Recovery repeats it if the process dies between writes.
export async function revokeRemovedSeat(teamId: string, userId?: string, sweep = false) {
  if (!isCloud()) return
  if (!sweep) disconnectRemovedMember(teamId, userId)
  await cloudTransaction(async (tx) => {
    const { accounts, requests } = cloudStore()
    const { session } = tx

    if (!sweep)
      await requests.updateMany(
        { teamId, ...(userId ? { userId } : {}), state: 'pending' },
        { $set: { state: 'stale' } },
        { session },
      )
    const account = await accounts.findOne(
      { _id: teamId, authority: 'cloud', suspended: false },
      { session },
    )

    if (!account?.seat || (userId && userId !== account.seat.userId)) return

    try {
      const current = await currentMember(tx, account.seat)

      if (sameSeat(account.seat, current.seat)) return
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'not_found')) throw error
    }
    account.suspended = true
    await saveAccount(tx, account)
    await stopWork(tx, account.seat)
    await emit(tx, account.seat, 'revoked', teamId)
  })
}

export function cancelRun(member: Member, runId: string) {
  return cloudTransaction(async (tx) => {
    const { seat } = await currentMember(tx, member, true)
    const run = await cloudStore().runs.findOne({ ...seat, _id: runId }, { session: tx.session })

    if (!run) throw unavailable()
    await stopRun(tx, run)

    return run.state === 'active' ? 'stop_requested' : run.state
  })
}
