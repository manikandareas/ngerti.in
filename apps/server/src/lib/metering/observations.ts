import { emit } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { hasDemand } from '@/lib/cloud-compute/handoff'
import { notifyReady } from '@/lib/cloud-compute/notices'
import { initialTail, closeOperation } from '@/lib/cloud-compute/progress'
import { verifyConnection } from '@/lib/entitlements/model'
import { authorize, sameSeat, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { allocationFor } from './allocations'
import { closeHold, requireManagedCredit, terminal } from './holds'
import { confirmEvent, dispatched } from './outbox'
import { pauseAllocation } from './stop'

import type { Command } from './outbox'
import type { Allocation, Interval } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Observation = {
  workspace: string
  machineId: string
  diskId: string
  reference: string
  observedAt: Date
}

async function openInterval(tx: Transaction, machine: Allocation) {
  const interval = await cloudStore().intervals.findOne(
    {
      allocationId: machine._id,
      generation: machine.generation,
      open: true,
    },
    { session: tx.session },
  )

  if (!interval) throw stale()

  return interval
}

function matches(machine: Allocation, receipt: Observation, now: Date) {
  if (
    !receipt.machineId ||
    !receipt.diskId ||
    !Number.isFinite(receipt.observedAt.getTime()) ||
    receipt.observedAt > now ||
    machine.workspace !== receipt.workspace ||
    (machine.machineId && receipt.machineId !== machine.machineId) ||
    (machine.diskId && receipt.diskId !== machine.diskId)
  )
    throw stale()
}

async function canJoin(tx: Transaction, machine: Allocation) {
  if (
    machine.desired !== 'running' ||
    machine.state !== 'provisioning' ||
    machine.deadline <= tx.now
  )
    return false
  try {
    const { seat, period } = await authorize(tx, machine, machine.revision, machine.modelPayer)

    await verifyConnection(tx, machine)

    if (machine.modelPayer === 'cloud') await requireManagedCredit(tx, period)

    return (
      sameSeat(machine, seat) && period._id === machine.periodId && (await hasDemand(tx, machine))
    )
  } catch (error) {
    if (error instanceof AppError) return false
    throw error
  }
}

function validStart(
  proof: Observation & { deviceId: string; startedAt: Date | null },
  requestedAt: Date,
) {
  if (proof.startedAt === null) return !proof.deviceId

  return (
    Number.isFinite(proof.startedAt.getTime()) &&
    proof.startedAt >= requestedAt &&
    proof.observedAt >= proof.startedAt
  )
}

function withinWindow(
  proof: Observation & { deviceId: string; hardStop: Date },
  machine: Allocation,
  now: Date,
) {
  return (
    proof.deviceId === machine.deviceId &&
    proof.hardStop <= machine.hardStop &&
    proof.hardStop > now
  )
}

export function confirmReady(
  claim: Command,
  proof: Observation & { deviceId: string; startedAt: Date | null; hardStop: Date },
) {
  return cloudTransaction(async (tx) => {
    const { session, now } = tx
    const { intervals, allocations } = cloudStore()
    const event = await dispatched(tx, claim)

    if (event.kind !== 'provision' && event.kind !== 'resume') throw stale()
    const machine = await allocationFor(tx, event, event.target, event.generation)
    const interval = await openInterval(tx, machine)

    matches(machine, proof, now)
    if (claim.supplierKey !== machine.supplierKey || !validStart(proof, interval.requestedAt))
      throw stale()
    const ready = withinWindow(proof, machine, now) && (await canJoin(tx, machine))
    const fields = {
      machineId: proof.machineId,
      diskId: proof.diskId,
      lastObservedAt: proof.observedAt,
      ...(!ready && machine.version && event.kind === 'provision'
        ? { cleanupAfter: now, retentionUntil: now }
        : {}),
      ...(ready
        ? {
            state: 'ready' as const,
            hardStop: proof.hardStop,
            ...(await initialTail(tx, machine, proof.hardStop)),
          }
        : {}),
    }

    await allocations.updateOne({ _id: machine._id }, { $set: fields }, { session })
    await intervals.updateOne(
      { _id: interval._id },
      {
        $set: {
          ...(proof.startedAt
            ? { supplierStart: proof.startedAt }
            : { supplierStartUnknown: true }),
          ...(ready ? { readyAt: now, cutoff: proof.hardStop } : {}),
        },
      },
      { session },
    )
    await confirmEvent(tx, event, proof.reference)
    if (ready && machine.version) await notifyReady(tx, machine)
    if (!ready) {
      await pauseAllocation(tx, machine)
      await emit(tx, machine, 'incident', machine._id)
    }

    return ready
  })
}

export function readySeconds(interval: Pick<Interval, 'readyAt' | 'cutoff'>, stoppedAt: Date) {
  if (!interval.readyAt) return 0
  const end = Math.min(interval.cutoff.getTime(), stoppedAt.getTime())

  return Math.max(0, Math.floor((end - interval.readyAt.getTime()) / 1000))
}

export function confirmPaused(claim: Command, proof: Observation) {
  return cloudTransaction(async (tx) => {
    const { session } = tx
    const { allocations, holds, intervals, runs } = cloudStore()
    const event = await dispatched(tx, claim)

    if (event.kind !== 'pause') throw stale()
    const machine = await allocationFor(tx, event, event.target, event.generation)

    matches(machine, proof, tx.now)
    const interval = await openInterval(tx, machine)

    if (
      (!interval.supplierStart && !interval.supplierStartUnknown) ||
      proof.observedAt < (interval.readyAt ?? interval.supplierStart ?? interval.requestedAt)
    )
      throw stale()
    const hold = await holds.findOne({ _id: interval.holdId }, { session })

    if (!hold) throw stale()
    const actual = readySeconds(interval, proof.observedAt)
    const supplierSeconds = interval.supplierStart
      ? Math.ceil((proof.observedAt.getTime() - interval.supplierStart.getTime()) / 1000)
      : undefined
    const customerSeconds = terminal(hold)
      ? (hold.charged ?? 0)
      : await closeHold(tx, hold, {
          kind: 'settled',
          receipt: { reference: proof.reference, actual, at: proof.observedAt },
        })

    await intervals.updateOne(
      { _id: interval._id },
      {
        $set: {
          open: false,
          stoppedAt: proof.observedAt,
          ...(supplierSeconds !== undefined ? { supplierSeconds } : {}),
          customerSeconds,
        },
      },
      { session },
    )
    await allocations.updateOne(
      { _id: machine._id },
      {
        $set: { state: 'paused', lastObservedAt: proof.observedAt },
      },
      { session },
    )
    const interrupted = await runs.findOneAndUpdate(
      {
        allocationId: machine._id,
        generation: machine.generation,
        state: { $in: ['active', 'stop_requested'] },
      },
      { $set: { state: 'interrupted' } },
      { session },
    )

    if (interrupted) await closeOperation(tx, interrupted, false)
    if (interrupted)
      await cloudStore().events.updateMany(
        {
          kind: 'stop',
          target: interrupted._id,
          generation: machine.generation,
          state: { $ne: 'done' },
        },
        { $set: { state: 'done', receipt: proof.reference } },
        { session },
      )
    await confirmEvent(tx, event, proof.reference)

    return { supplierSeconds, customerSeconds }
  })
}

export function confirmDeleted(claim: Command, proof: Observation & { snapshotsDeleted: boolean }) {
  return cloudTransaction(async (tx) => {
    const { session } = tx
    const { allocations, fleet } = cloudStore()
    const event = await dispatched(tx, claim)

    if (event.kind !== 'delete' || !proof.snapshotsDeleted) throw stale()
    const machine = await allocationFor(tx, event, event.target, event.generation)

    matches(machine, proof, tx.now)
    if (
      machine.state !== 'cleanup_pending' ||
      !machine.lastObservedAt ||
      proof.observedAt < machine.lastObservedAt
    )
      throw stale()
    await allocations.updateOne(
      { _id: machine._id },
      {
        $set: {
          live: false,
          state: 'deleted',
          lastObservedAt: proof.observedAt,
          deleteReceipt: proof.reference,
        },
      },
      { session },
    )
    const result = await fleet.updateOne(
      { _id: 'personal', claimed: { $gt: 0 } },
      { $inc: { claimed: -1 } },
      { session },
    )

    if (!result.modifiedCount) throw stale()
    await confirmEvent(tx, event, proof.reference)
  })
}
