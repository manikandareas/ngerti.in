import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { openIncident } from '@/lib/cloud-admin/incidents'
import { stale } from '@/lib/entitlements/scope'
import { claimCommand, dispatched, unknownCommand } from '@/lib/metering/outbox'
import { stopWork } from '@/lib/metering/stop'

import type { Machine, SupplierOp } from './instabox'
import type { Generation } from './supplier'
import type { Allocation, Event } from '@/lib/billing/records'
import type { Command } from '@/lib/metering/outbox'

export type Job = Generation & { command: Command }

export async function take(event: Event, machine: Allocation, worker: string) {
  if (event.state === 'queued') return claimCommand(event._id, worker)
  if (!event.worker || !event.leaseUntil || event.state === 'done') return null
  const supplierKey =
    event.kind === 'provision' || event.kind === 'resume' ? machine.supplierKey : event._id

  return {
    worker: event.worker,
    id: event._id,
    attempt: event.attempt,
    supplierKey,
    leaseUntil: event.leaseUntil,
  }
}

export async function recordOrder({ command, machine }: Job, order: SupplierOp) {
  const start = order.type === 'create' || order.type === 'start' || order.type === 'resume'

  await cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const { allocations, events } = cloudStore()
    const event = await dispatched(tx, command)

    if (machine.machineId && order.machineId !== machine.machineId) throw stale()
    if (event.providerAction !== order.type) throw stale()
    const result = await allocations.updateOne(
      { _id: machine._id, generation: machine.generation, live: true },
      {
        $set: { machineId: order.machineId, supplierOperationId: order.id },
      },
      opts,
    )

    if (!result.matchedCount) throw stale()
    await events.updateOne(
      { _id: event._id },
      {
        $set: {
          providerOperationId: order.id,
          providerStep: 'ordered',
          nextAt: tx.now,
          leaseUntil: new Date(tx.now.getTime() + (start ? 600_000 : 60_000)),
        },
      },
      opts,
    )
  })
}

export async function markStep(
  job: Job,
  fields: Partial<
    Pick<Event, 'providerAction' | 'providerStep' | 'maxMinutes' | 'startedAt' | 'snapshotIds'>
  >,
) {
  await cloudTransaction(async (tx) => {
    const event = await dispatched(tx, job.command)

    if (
      event.providerStep !== job.event.providerStep ||
      event.providerOperationId !== job.event.providerOperationId
    )
      throw stale()
    await cloudStore().events.updateOne(
      { _id: event._id },
      { $set: fields },
      { session: tx.session },
    )
  })
  Object.assign(job.event, fields)
}

export async function recordObservation(machine: Allocation, remote: Machine) {
  const now = new Date()

  await cloudStore().allocations.updateOne(
    { _id: machine._id, generation: machine.generation, live: true },
    {
      $set: { lastInventoryAt: now, lastObservedAt: now, observedState: remote.state },
    },
  )
}

export function contain(machine: Allocation, issue: string, cleanup = false) {
  return cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const current = await cloudStore().allocations.findOne(
      { _id: machine._id, generation: machine.generation, live: true },
      opts,
    )

    if (!current) return
    await stopWork(tx, current)
    await cloudStore().allocations.updateOne(
      { _id: machine._id },
      {
        $set: {
          quarantinedAt: current.quarantinedAt ?? tx.now,
          issue,
          ...(cleanup ? { cleanupAfter: tx.now } : {}),
        },
      },
      opts,
    )
    await openIncident(tx, machine, digest(machine._id, machine.generation, issue), {
      kind: cleanup ? 'setup_failed' : 'unmatched_machine',
      allocationId: machine._id,
      generation: machine.generation,
    })
  })
}

export async function uncertain({ command, event, machine }: Job) {
  const { events } = cloudStore()
  const row = await events.findOne({ _id: event._id, state: { $ne: 'done' } })

  if (!row) return
  if (row.state === 'dispatching') await unknownCommand(command)
  const delay = Math.min(300_000, 2_000 * 2 ** Math.min(row.providerAttempt ?? 0, 8))

  await events.updateOne(
    { _id: row._id, state: 'pending' },
    { $set: { nextAt: new Date(Date.now() + delay) }, $inc: { providerAttempt: 1 } },
  )
  if (event.kind === 'provision' || event.kind === 'resume') {
    await cloudTransaction(async (tx) => {
      const active = await cloudStore().allocations.findOne(
        { _id: machine._id, generation: machine.generation, live: true },
        { session: tx.session },
      )

      if (active) {
        await stopWork(tx, active)
        await cloudStore().allocations.updateOne(
          { _id: active._id, generation: active.generation, live: true },
          { $set: { state: 'unknown' } },
          { session: tx.session },
        )
      }
    })
  }
}
