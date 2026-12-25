import { config } from '@/config'
import { mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { disabled } from '@/lib/cloud-admin/policy'
import { currentMember, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { managedRuntime } from '@/lib/managed-ai/catalog'
import { allocationFor } from '@/lib/metering/allocations'
import { stopRun, stopWork } from '@/lib/metering/stop'

import { ended, operations, parked, waiting } from './store'

import type { Operation } from './store'
import type { Allocation, Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'
import type { Policy } from '@/lib/cloud-admin/store'

export function projectOperation(row: Operation) {
  return {
    id: row._id,
    state: row.state,
    source: row.source,
    sessionId: row.channelId ?? row.targetId ?? null,
    ref: row.ref,
    createdAt: row.createdAt.toISOString(),
    deadline: row.deadline.toISOString(),
    notify: row.notify,
    reason: row.reason ?? null,
    canCancel: waiting.includes(row.state) || row.state === 'running',
  }
}

export function readOperation(member: Member, id: string) {
  return cloudTransaction(async (tx) => {
    const { seat } = await currentMember(tx, member)
    const op = await operations().findOne({ ...seat, _id: id }, { session: tx.session })

    if (!op) throw unavailable()

    return projectOperation(op)
  })
}

export async function computerStatus(
  tx: Transaction,
  seat: Seat,
  machine: Allocation | null,
  { active, global, team }: { active: boolean; global: Policy; team: Policy },
) {
  const visible = await operations()
    .find(
      {
        ...seat,
        $or: [
          { state: { $nin: ended } },
          { changedAt: { $gte: new Date(tx.now.getTime() - 300000) } },
        ],
      },
      { session: tx.session },
    )
    .sort({ createdAt: -1 })
    .limit(32)
    .toArray()
  const provision = active && provisioningAllowed(tx, machine, global, team)
  const computer = machine
    ? {
        id: machine._id,
        runtimeId: managedRuntime(machine),
        state: machine.state,
        generation: machine.generation,
        retentionUntil: machine.retentionUntil?.toISOString() ?? null,
        idleUntil: machine.state === 'ready' ? (machine.idleUntil?.toISOString() ?? null) : null,
        hardStop: machine.desired === 'running' ? machine.hardStop.toISOString() : null,
        canPause: machine.desired === 'running',
        canResume: provision && machine.state === 'paused',
      }
    : null

  return { operations: visible.map(projectOperation), computer, provision }
}

function provisioningAllowed(
  tx: Transaction,
  machine: Allocation | null,
  global: Policy,
  team: Policy,
) {
  if (!config.cloud.provisioning || !managedProvisioning()) return false
  if (disabled(global, 'provisioning', tx.now) || disabled(team, 'provisioning', tx.now))
    return false

  return (
    !machine ||
    (['paused', 'provisioning'].includes(machine.state) &&
      !machine.quarantinedAt &&
      !machine.cleanupAfter)
  )
}

function managedProvisioning() {
  return Boolean(config.cloud.aiProvider && (config.cloud.fixtures || config.cloud.computer))
}

function change(member: Member, key: string, reason: string) {
  return { actorId: member.userId, teamId: member.teamId, key, reason }
}

export async function cancel(tx: Transaction, op: Operation) {
  const { session } = tx
  const { runs, allocations } = cloudStore()
  const machine = await allocations.findOne(
    { _id: op.allocationId, generation: op.generation, live: true },
    { session },
  )
  const uncertain = op.dispatching === true || Boolean(op.runId)

  await operations().updateOne(
    { _id: op._id },
    {
      $set: { state: uncertain ? 'cancel_requested' : 'canceled', changedAt: tx.now },
    },
    { session },
  )
  if (!uncertain) await parked().deleteOne({ _id: op._id }, { session })
  if (!machine) return
  if (op.runId) {
    const run = await runs.findOne(
      { _id: op.runId, generation: op.generation, allocationId: op.allocationId },
      { session },
    )

    if (run?.state === 'active') await stopRun(tx, run)

    return
  }
  if (machine.state !== 'provisioning') return
  const other = await operations().findOne(
    {
      allocationId: machine._id,
      generation: machine.generation,
      state: { $in: waiting },
    },
    { session },
  )

  if (!other) await stopWork(tx, machine)
}

export function updateOperation(
  member: Member,
  key: string,
  id: string,
  action: 'cancel' | 'notify',
) {
  return mutate(
    change(member, key, action),
    `operation_${action}`,
    [id],
    async (tx) => {
      const { seat } = await currentMember(tx, member, true)
      const op = await operations().findOne({ ...seat, _id: id }, { session: tx.session })

      if (!op) throw unavailable()
      if (action === 'notify') {
        if (!waiting.includes(op.state)) throw stale()
        await operations().updateOne(
          { _id: id },
          { $set: { notify: true } },
          { session: tx.session },
        )
      } else if (!ended.includes(op.state) && op.state !== 'cancel_requested') await cancel(tx, op)

      return { id, revision: op.generation }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}

export function pauseComputer(member: Member, key: string, id: string, generation: number) {
  return mutate(
    change(member, key, 'explicit_pause'),
    'pause',
    [id, generation],
    async (tx) => {
      const { seat } = await currentMember(tx, member, true)
      const machine = await allocationFor(tx, seat, id, generation)

      if (!sameSeat(machine, seat)) throw unavailable()
      await stopWork(tx, member)
      const filter = { allocationId: id, generation, state: { $nin: ended } }

      await operations().updateMany(
        filter,
        { $set: { state: 'cancel_requested', changedAt: tx.now } },
        { session: tx.session },
      )

      return { id, revision: generation }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}
