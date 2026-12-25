import { config } from '@/config'
import { digest, emit } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { requireBudget } from '@/lib/cloud-admin/budget'
import { admission } from '@/lib/cloud-admin/policy'
import { adminStore } from '@/lib/cloud-admin/store'
import { verifyConnection } from '@/lib/entitlements/model'
import { authorize, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'

import { allocationFor } from './allocations'
import { markPending, requireManagedCredit } from './holds'

import type { Allocation, Event } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

const commands = new Set<Event['kind']>(['provision', 'resume', 'stop', 'pause', 'delete'])

// Local consumers write their effect and deduplication receipt in one snapshot.
// Never make a network request from the callback.
export function consumeEvent(
  id: string,
  consumer: string,
  apply: (tx: Transaction, event: Event) => Promise<void>,
) {
  return cloudTransaction(async (tx) => {
    const { session, now } = tx
    const { events, receipts } = cloudStore()
    const event = await events.findOne({ _id: id }, { session })

    if (!event || commands.has(event.kind)) throw unavailable()
    const _id = digest(consumer, id)

    if (await receipts.findOne({ _id }, { session })) return false
    await apply(tx, event)
    await receipts.insertOne({ _id, eventId: id, consumer, at: now }, { session })
    await events.updateOne({ _id: id }, { $set: { state: 'done' } }, { session })

    return true
  })
}

async function dispatchHold({ session }: Transaction, machine: Allocation) {
  const { intervals, holds } = cloudStore()
  const interval = await intervals.findOne(
    { allocationId: machine._id, generation: machine.generation, open: true },
    { session },
  )

  if (!interval) throw stale()
  const updated = await holds.updateOne(
    { _id: interval.holdId, state: 'reserved' },
    { $set: { state: 'dispatching' } },
    { session },
  )

  if (!updated.modifiedCount) throw stale()
}

async function claimStartHold(tx: Transaction, event: Event, machine: Allocation) {
  const { now } = tx
  const { seat, period, noticeRevision } = await authorize(
    tx,
    event,
    machine.revision,
    machine.modelPayer,
  )

  if (
    machine.quarantinedAt ||
    (machine.noticeRevision !== undefined && machine.noticeRevision !== noticeRevision)
  )
    throw stale()
  if (event.kind === 'provision' || !config.cloud.fixtures) await requireBudget(tx)
  await admission(
    tx,
    machine,
    event.kind === 'provision' ? 'provisioning' : 'all',
    `dispatch_${event.kind}`,
  )
  await verifyConnection(tx, machine)

  if (
    !sameSeat(machine, seat) ||
    period._id !== machine.periodId ||
    machine.deadline <= now ||
    machine.desired !== 'running' ||
    machine.state !== 'provisioning' ||
    (event.kind === 'provision' && !config.cloud.provisioning)
  )
    throw stale()
  if (machine.modelPayer === 'cloud') await requireManagedCredit(tx, period)
  await dispatchHold(tx, machine)

  return machine.supplierKey
}

async function validateCommand(tx: Transaction, event: Event) {
  const { session } = tx
  const { runs, intervals } = cloudStore()

  if (event.kind === 'stop') {
    const run = await runs.findOne(
      {
        _id: event.target,
        teamId: event.teamId,
        userId: event.userId,
        generation: event.generation,
        state: 'stop_requested',
      },
      { session },
    )

    if (!run) throw stale()

    return event._id
  }
  const machine = await allocationFor(tx, event, event.target, event.generation)

  if (event.kind === 'provision' || event.kind === 'resume')
    return claimStartHold(tx, event, machine)
  if (!machine.machineId) throw stale()
  if (event.kind === 'pause') {
    const started = await intervals.findOne(
      {
        allocationId: machine._id,
        generation: machine.generation,
        open: true,
        $or: [{ supplierStart: { $exists: true } }, { supplierStartUnknown: true }],
      },
      { session },
    )

    if (machine.desired !== 'paused' || !started) throw stale()
  } else if (event.kind !== 'delete' || machine.desired !== 'deleted') throw stale()

  return event._id
}

export function claimCommand(id: string, worker: string) {
  return cloudTransaction(async (tx) => {
    const { session, now } = tx
    const { events } = cloudStore()
    const event = await events.findOne(
      { _id: id, state: 'queued', nextAt: { $lte: now } },
      { session },
    )

    if (!event || !commands.has(event.kind)) return null
    if (!worker || !(config.cloud.fixtures || config.cloud.computer)) throw unavailable()
    if (
      (event.kind === 'provision' || event.kind === 'resume') &&
      (await adminStore().drains.findOne({ _id: digest(worker), active: true }, { session }))
    )
      return null
    const supplierKey = await validateCommand(tx, event)
    const leaseUntil = new Date(now.getTime() + 60_000)
    const updated = await events.updateOne(
      { _id: id, state: 'queued' },
      {
        $inc: { attempt: 1 },
        $set: { state: 'dispatching', worker, leaseUntil },
      },
      { session },
    )

    if (!updated.modifiedCount) return null

    return { id, supplierKey, worker, attempt: event.attempt + 1, leaseUntil }
  })
}

export type Command = NonNullable<Awaited<ReturnType<typeof claimCommand>>>

export async function dispatched(tx: Transaction, claim: Command) {
  const event = await cloudStore().events.findOne(
    {
      _id: claim.id,
      worker: claim.worker,
      attempt: claim.attempt,
      state: { $in: ['dispatching', 'pending'] },
    },
    { session: tx.session },
  )

  if (!event) throw stale()

  return event
}

export async function confirmEvent(tx: Transaction, event: Event, receipt: string) {
  if (!receipt) throw stale()
  const { events, receipts } = cloudStore()
  const { session, now } = tx

  await receipts.insertOne(
    { _id: digest('supplier', event._id), eventId: event._id, consumer: 'supplier', at: now },
    { session },
  )
  await events.updateOne({ _id: event._id }, { $set: { state: 'done', receipt } }, { session })
}

// A timeout transfers responsibility to reconciliation, never to another sender.
export async function markCommandPending(tx: Transaction, event: Event) {
  const { events, allocations } = cloudStore()
  const { session } = tx
  const result = await events.updateOne(
    { _id: event._id, state: 'dispatching', attempt: event.attempt },
    { $set: { state: 'pending', nextAt: tx.now } },
    { session },
  )

  if (!result.modifiedCount) return
  if (event.kind === 'provision' || event.kind === 'resume' || event.kind === 'pause') {
    const { intervals, holds } = cloudStore()
    const interval = await intervals.findOne(
      { allocationId: event.target, generation: event.generation, open: true },
      { session },
    )
    const hold = interval && (await holds.findOne({ _id: interval.holdId }, { session }))

    if (hold?.state === 'dispatching') await markPending(tx, hold)
  }
  if (event.kind === 'provision' || event.kind === 'resume')
    await allocations.updateOne(
      { _id: event.target, generation: event.generation, live: true },
      { $set: { state: 'unknown' } },
      { session },
    )
  await emit(tx, event, 'incident', event._id)
}

export function unknownCommand(claim: Command) {
  return cloudTransaction(async (tx) => {
    await markCommandPending(tx, await dispatched(tx, claim))
  })
}
