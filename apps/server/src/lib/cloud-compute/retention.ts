import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { currentMember, sameSeat } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { requestDeletion } from '@/lib/metering/allocations'
import { stopWork } from '@/lib/metering/stop'

import { warnRetention } from './notices'

import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

const PERSONAL_RETENTION = 30 * 86400_000

async function departed(tx: Transaction, machine: Allocation) {
  try {
    return !sameSeat((await currentMember(tx, machine, true)).seat, machine)
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') return true
    throw error
  }
}

async function deadline(tx: Transaction, machine: Allocation) {
  if (machine.cleanupAfter) return machine.cleanupAfter
  const { teamId, userId, joinedAt } = machine
  const opts = { session: tx.session }
  const latest = await cloudStore().periods.findOne(
    {
      teamId,
      userId,
      joinedAt,
      start: { $lte: tx.now },
    },
    { ...opts, sort: { end: -1 } },
  )

  if (!latest) return machine.retentionUntil
  const end = new Date(latest.end.getTime() + PERSONAL_RETENTION)

  if (!(await departed(tx, machine))) return end

  return new Date(
    Math.min(
      end.getTime(),
      machine.retentionUntil?.getTime() ?? Infinity,
      tx.now.getTime() + PERSONAL_RETENTION,
    ),
  )
}

async function retain(tx: Transaction, row: Allocation) {
  const { session, now } = tx
  const { allocations } = cloudStore()
  const machine = await allocations.findOne(
    {
      _id: row._id,
      generation: row.generation,
      live: true,
      desired: { $ne: 'deleted' },
    },
    { session },
  )

  if (!machine) return
  const until = await deadline(tx, machine)

  if (!until) return
  const due = until <= now

  if (machine.retentionUntil?.getTime() !== until.getTime() || due) {
    await allocations.updateOne(
      { _id: machine._id },
      {
        $set: { retentionUntil: until, ...(due ? { cleanupAfter: until } : {}) },
      },
      { session },
    )
  }
  if (!due) return warnRetention(tx, machine, until)
  if (machine.state !== 'paused') return stopWork(tx, machine)
  await requestDeletion(
    {
      teamId: machine.teamId,
      actorId: 'system',
      key: digest('cleanup', machine._id, machine.generation, until),
      reason: 'disk_retention',
      transaction: tx,
    },
    machine.userId,
    machine._id,
    machine.generation,
    until,
  )
}

export async function maintainRetention() {
  for await (const row of cloudStore().allocations.find({
    live: true,
    desired: { $ne: 'deleted' },
    $or: [{ version: { $exists: true } }, { cleanupAfter: { $exists: true } }],
  }))
    await cloudTransaction((tx) => retain(tx, row))
}
