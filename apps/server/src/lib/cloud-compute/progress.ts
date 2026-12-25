import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { sameSeat, stale } from '@/lib/entitlements/scope'

import { operations, parked, waiting } from './store'

import type { Operation } from './store'
import type { Allocation, Run } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export function generationOf(machine: Allocation) {
  return { allocationId: machine._id, generation: machine.generation }
}

export function tail(now: Date, cutoff: Date, interactive: boolean, previous?: Date) {
  const until = new Date(
    Math.min(cutoff.getTime(), now.getTime() + (interactive ? 15 : 2) * 60_000),
  )
  const interactiveUntil = interactive ? until : previous
  const idleUntil = interactiveUntil && interactiveUntil > until ? interactiveUntil : until

  return { idleUntil, ...(interactiveUntil ? { interactiveUntil } : {}) }
}

export async function initialTail(tx: Transaction, machine: Allocation, hardStop: Date) {
  if (!machine.version) return {}
  const request = await operations().findOne(
    { ...generationOf(machine), state: { $in: waiting }, source: { $ne: 'routine' } },
    { session: tx.session },
  )

  return tail(tx.now, hardStop, Boolean(request))
}

function matchesRequest(row: Operation, run: Run, messageId?: string) {
  if (row.source === 'task') return run.streamId === row.streamId
  if (row.source === 'chat') return row.channelId === run.channelId && messageId === row._id

  return (
    row.source === 'routine' &&
    (!row.streamId || run.streamId === row.streamId) &&
    row.trigger?.id === run.trigger?.id &&
    row.trigger?.revision === run.trigger?.revision &&
    messageId === row.messageId
  )
}

// A model lease and ownership of the parked message commit together. A late
// launcher cannot consume the next user's request or an edited selection.
export async function linkOperation(
  tx: Transaction,
  machine: Allocation,
  run: Run,
  messageId?: string,
) {
  if (!machine.version) return
  const opts = { session: tx.session }
  const row = await operations().findOneAndUpdate(
    {
      ...generationOf(machine),
      dispatching: true,
      state: 'queued',
      version: machine.version,
      source: run.source,
      revision: run.revision,
      connectionId: run.binding.connection,
      targetId: run.sessionId,
      noticeRevision: run.noticeRevision,
      deadline: { $gt: tx.now },
    },
    {
      $set: { state: 'running', changedAt: tx.now, runId: run._id, streamId: run.streamId },
      $unset: { dispatching: '' },
    },
    opts,
  )

  if (
    !row ||
    !sameSeat(row, run) ||
    row.bindingRevision !== digest(run.binding) ||
    !matchesRequest(row, run, messageId)
  )
    throw stale()
  const consumed = await parked().deleteOne({ _id: row._id, targetId: run.sessionId }, opts)

  if (!consumed.deletedCount) throw stale()
}

export async function closeOperation(tx: Transaction, run: Run, success: boolean) {
  const { session, now } = tx
  const row = await operations().findOne({ runId: run._id }, { session })

  if (!row) return
  const outcome = success ? 'completed' : 'failed'
  const state = row.state === 'cancel_requested' ? 'canceled' : outcome
  const failure = state === 'failed' ? { reason: run.refusal ?? 'interrupted' } : {}

  await operations().updateOne(
    { _id: row._id },
    { $set: { state, changedAt: now, ...failure } },
    { session },
  )
  const { allocations } = cloudStore()
  const machine = await allocations.findOne(
    { _id: row.allocationId, generation: row.generation, desired: 'running' },
    { session },
  )

  if (!machine) return
  const deadlines = tail(now, machine.hardStop, row.source !== 'routine', machine.interactiveUntil)

  await allocations.updateOne({ _id: machine._id }, { $set: deadlines }, { session })
}
