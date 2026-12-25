import { randomUUID } from 'node:crypto'

import { digest, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { admission } from '@/lib/cloud-admin/policy'
import { adminStore } from '@/lib/cloud-admin/store'
import { linkOperation, closeOperation } from '@/lib/cloud-compute/progress'
import { authorize, currentMember, sameSeat, stale } from '@/lib/entitlements/scope'

import { allocationFor } from './allocations'
import { binding, checkRoutine } from './binding'
import { requireManagedCredit } from './holds'

import type { Change } from '@/lib/billing/mutation'
import type { Allocation, Member, Run, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

const TURN_MS = 45 * 60_000
const LEASE_MS = 60_000

type RunInput = {
  streamId?: string
  messageId?: string
  directTask?: boolean
  triggerId?: string
  channelId?: string
  connectionId?: string
  sessionId: string
  allocationId: string
  generation: number
  worker: string
  revision: number
}

async function requireReady(
  tx: Transaction,
  input: RunInput,
  machine: Allocation,
  seat: Seat,
  periodId: string,
) {
  const { worker, revision } = input
  const { session, now } = tx

  if (
    !worker ||
    machine.state !== 'ready' ||
    machine.desired !== 'running' ||
    !sameSeat(machine, seat) ||
    machine.revision !== revision ||
    machine.periodId !== periodId ||
    machine.hardStop <= now
  )
    throw stale()
  if (
    machine.quarantinedAt ||
    (await adminStore().drains.findOne({ _id: digest(worker), active: true }, { session }))
  )
    throw stale()
}

function runSource(input: RunInput, selected: Run['binding']): Run['source'] {
  if (input.triggerId) return 'routine'

  return selected.parent || input.directTask ? 'task' : 'chat'
}

export function beginRun(change: Change, input: RunInput) {
  const { sessionId, allocationId, generation, worker, revision } = input
  const member = { teamId: change.teamId, userId: change.actorId }

  return mutate(
    change,
    'run',
    [
      sessionId,
      allocationId,
      generation,
      worker,
      revision,
      input.streamId,
      input.messageId,
      input.directTask,
      input.triggerId,
      input.connectionId,
      input.channelId,
    ],
    async (tx) => {
      const { session, now } = tx
      const { accounts, runs, allocations } = cloudStore()
      const machine = await allocationFor(tx, member, allocationId, generation)
      const { account, period, seat, noticeRevision } = await authorize(
        tx,
        member,
        revision,
        machine.modelPayer,
      )

      await requireReady(tx, input, machine, seat, period._id)
      await admission(tx, seat, machine.modelPayer === 'cloud' ? 'ai' : 'all', 'begin_run')
      const selected = await binding(tx, machine, sessionId, input.channelId)

      if (selected.processor && (!input.streamId || selected.connection !== input.connectionId))
        throw stale()
      const trigger = input.triggerId
        ? await checkRoutine(tx, member, sessionId, input.triggerId, input.streamId)
        : undefined

      if (selected.payer === 'cloud') await requireManagedCredit(tx, period)
      const cutoff = new Date(
        Math.min(now.getTime() + TURN_MS, machine.hardStop.getTime(), period.end.getTime()),
      )
      const run: Run = {
        ...seat,
        _id: randomUUID(),
        sessionId,
        actorId: member.userId,
        ...(input.streamId ? { streamId: input.streamId } : {}),
        ...(trigger ? { trigger } : {}),
        ...(input.channelId ? { channelId: input.channelId } : {}),
        source: runSource(input, selected),
        allocationId,
        generation,
        periodId: period._id,
        revision,
        fence: account.fence + 1,
        worker,
        startedAt: now,
        cutoff,
        expiresAt: new Date(Math.min(now.getTime() + LEASE_MS, cutoff.getTime())),
        state: 'active',
        binding: selected,
        ...(selected.processor ? { noticeRevision } : {}),
        spent: 0,
      }

      await accounts.updateOne({ _id: account._id }, { $inc: { fence: 1 } }, { session })
      await allocations.updateOne(
        { _id: allocationId },
        { $set: { state: 'running' } },
        { session },
      )
      await linkOperation(tx, machine, run, input.messageId)
      await runs.insertOne(run, { session })

      return { id: run._id, revision: run.fence }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}

export type Lease = Member & { runId: string; worker: string; fence: number; generation: number }

async function recheckBinding(tx: Transaction, run: Run, machine: Allocation) {
  if (run.trigger) {
    const trigger = await checkRoutine(tx, run, run.sessionId, run.trigger.id, run.streamId)

    if (trigger.revision !== run.trigger.revision) throw stale()
  }
  const current = await binding(tx, machine, run.sessionId, run.channelId)

  if (digest(current) !== digest(run.binding)) throw stale()
}

export async function activeRun(tx: Transaction, lease: Lease) {
  const { runId, teamId, userId, fence, generation, worker } = lease
  const run = await cloudStore().runs.findOneAndUpdate(
    {
      _id: runId,
      teamId,
      userId,
      fence,
      generation,
      worker,
      state: 'active',
      expiresAt: { $gt: tx.now },
    },
    { $set: { admissionFence: randomUUID() } },
    { session: tx.session },
  )

  if (!run) throw stale()
  const { seat, period, noticeRevision } = await authorize(tx, run, run.revision, run.binding.payer)
  const machine = await allocationFor(tx, seat, run.allocationId, generation)

  if (
    !sameSeat(run, seat) ||
    !sameSeat(machine, seat) ||
    machine.state !== 'running' ||
    machine.quarantinedAt ||
    machine.desired !== 'running' ||
    machine.revision !== run.revision ||
    run.periodId !== period._id ||
    run.actorId !== userId ||
    // Withdrawing and accepting again must never revive an old native turn.
    (run.binding.processor && run.noticeRevision !== noticeRevision) ||
    machine.hardStop < run.cutoff
  )
    throw stale()
  await recheckBinding(tx, run, machine)

  return { run, period }
}

export function renewRun(lease: Lease) {
  return cloudTransaction(async (tx) => {
    const { run } = await activeRun(tx, lease)
    const expiresAt = new Date(Math.min(tx.now.getTime() + LEASE_MS, run.cutoff.getTime()))

    await cloudStore().runs.updateOne(
      { _id: run._id },
      { $set: { expiresAt } },
      { session: tx.session },
    )

    return expiresAt
  })
}

export function finishRun(lease: Lease) {
  return cloudTransaction(async (tx) => {
    const { runs, holds, allocations } = cloudStore()
    const { session } = tx
    const { run } = await activeRun(tx, lease)

    if (
      await holds.findOne(
        { runId: run._id, state: { $in: ['reserved', 'dispatching', 'pending'] } },
        { session },
      )
    )
      throw stale()
    await closeOperation(tx, run, true)
    await runs.updateOne(
      { _id: run._id },
      { $set: { state: 'completed', completedAt: tx.now } },
      { session },
    )
    await allocations.updateOne(
      { _id: run.allocationId },
      { $set: { state: 'ready' } },
      { session },
    )
  })
}
