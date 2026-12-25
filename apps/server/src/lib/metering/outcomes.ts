import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { openIncident } from '@/lib/cloud-admin/incidents'
import { closeOperation } from '@/lib/cloud-compute/progress'
import { stale } from '@/lib/entitlements/scope'

import { allocationFor } from './allocations'
import { closeHold } from './holds'
import { confirmEvent, dispatched } from './outbox'
import { pauseAllocation } from './stop'

import type { Command } from './outbox'

type Proof = { reference: string; observedAt: Date }

// A stop acknowledgement does not settle model usage and does not stop the
// Computer clock. An independent pause acknowledgement closes that interval.
export function confirmStopped(claim: Command, proof: Proof & { runId: string; fence: number }) {
  return cloudTransaction(async (tx) => {
    const { runs, allocations } = cloudStore()
    const { session, now } = tx
    const event = await dispatched(tx, claim)

    if (
      event.kind !== 'stop' ||
      event.target !== proof.runId ||
      !Number.isFinite(proof.observedAt.getTime()) ||
      proof.observedAt < event.at ||
      proof.observedAt > now
    )
      throw stale()
    const run = await runs.findOneAndUpdate(
      {
        _id: proof.runId,
        teamId: event.teamId,
        userId: event.userId,
        fence: proof.fence,
        generation: event.generation,
        state: 'stop_requested',
      },
      { $set: { state: 'interrupted' } },
      { session },
    )

    if (!run) throw stale()
    const machine = await allocationFor(tx, run, run.allocationId, run.generation)

    await closeOperation(tx, run, false)
    if (machine.hardStop <= now) await pauseAllocation(tx, machine)
    else
      await allocations.updateOne(
        { _id: machine._id, desired: 'running', state: 'running' },
        { $set: { state: 'ready' } },
        { session },
      )
    await confirmEvent(tx, event, proof.reference)
  })
}

// Only an authoritative observation of no execution permits recovery without
// a machine ID. A timeout or a negative list result is insufficient.
export function confirmUnstarted(
  claim: Command,
  proof: Proof & {
    supplierKey: string
    outcome: 'not_created' | 'remained_paused'
  },
) {
  return cloudTransaction(async (tx) => {
    const { session, now } = tx
    const { holds, allocations, intervals, events, fleet } = cloudStore()
    const event = await dispatched(tx, claim)
    const create = event.kind === 'provision'

    if (
      (!create && event.kind !== 'resume') ||
      proof.outcome !== (create ? 'not_created' : 'remained_paused') ||
      !Number.isFinite(proof.observedAt.getTime()) ||
      proof.observedAt < event.at ||
      proof.observedAt > now
    )
      throw stale()
    const machine = await allocationFor(tx, event, event.target, event.generation)

    if (machine.supplierKey !== proof.supplierKey || claim.supplierKey !== machine.supplierKey)
      throw stale()
    const interval = await intervals.findOneAndUpdate(
      {
        allocationId: machine._id,
        generation: machine.generation,
        open: true,
        supplierStart: { $exists: false },
      },
      {
        $set: { open: false, stoppedAt: proof.observedAt, supplierSeconds: 0, customerSeconds: 0 },
      },
      { session },
    )
    const hold = interval && (await holds.findOne({ _id: interval.holdId }, { session }))

    if (!hold) throw stale()
    await closeHold(tx, hold, {
      kind: 'settled',
      receipt: { reference: proof.reference, actual: 0, at: proof.observedAt },
    })
    await allocations.updateOne(
      { _id: machine._id },
      {
        $set: create
          ? {
              state: 'deleted',
              live: false,
              desired: 'deleted',
              deleteReceipt: proof.reference,
              lastObservedAt: proof.observedAt,
            }
          : { state: 'paused', desired: 'paused', lastObservedAt: proof.observedAt },
      },
      { session },
    )
    await openIncident(tx, machine, event._id, {
      kind: 'setup_failed',
      allocationId: machine._id,
      generation: machine.generation,
      operationId: hold.operationId,
    })
    if (create) {
      const freed = await fleet.updateOne(
        { _id: 'personal', claimed: { $gt: 0 } },
        { $inc: { claimed: -1 } },
        { session },
      )

      if (!freed.modifiedCount) throw stale()
    }
    await events.updateMany(
      { kind: 'pause', target: machine._id, generation: machine.generation, state: 'queued' },
      { $set: { state: 'done', receipt: proof.reference } },
      { session },
    )
    await confirmEvent(tx, event, proof.reference)
  })
}
