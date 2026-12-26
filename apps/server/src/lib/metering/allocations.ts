import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { agentDevices } from '@/lib/agent/devices/device-record'
import { emit, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { requireBudget } from '@/lib/cloud-admin/budget'
import { enforce } from '@/lib/cloud-admin/policy'
import { personalConnection } from '@/lib/entitlements/model'
import { authorize, currentMember, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { requireManagedCredit, reserve } from './holds'
import { quantity } from './journal'
import { stopWork } from './stop'

import type { Change } from '@/lib/billing/mutation'
import type { Allocation, Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const FLEET_LIMIT = 10
const SETUP_MS = 10 * 60_000

async function claimCapacity(tx: Transaction, member: Member) {
  const { session } = tx

  await enforce(tx, member, 'provisioning')
  await requireBudget(tx)
  if (!config.cloud.provisioning || (!config.cloud.fixtures && !config.cloud.computer))
    throw unavailable()
  if (
    await agentDevices().findOne(
      {
        'box.teamId': member.teamId,
        $or: [{ 'box.createdBy': member.userId }, { userId: member.userId }],
      },
      { session },
    )
  )
    throw new AppError(409, 'existing_computer', 'Review the existing Computer first')
  const { fleet } = cloudStore()

  await fleet.updateOne(
    { _id: 'personal' },
    { $setOnInsert: { claimed: 0 } },
    { upsert: true, session },
  )
  const result = await fleet.updateOne(
    { _id: 'personal', claimed: { $lt: FLEET_LIMIT } },
    { $inc: { claimed: 1 } },
    { session },
  )

  if (!result.modifiedCount)
    throw new AppError(503, 'cloud_capacity_unavailable', 'No available capacity')
}

export type StartComputer = {
  revision: number
  seconds: number
  resume?: { allocationId: string; generation: number }
} & (
  | { modelPayer: 'customer'; connectionId: string }
  | { modelPayer: 'cloud' | 'none'; connectionId?: never }
)

function checkResume(
  old: Allocation | null,
  seat: Seat,
  resume: NonNullable<StartComputer['resume']>,
) {
  if (
    old?._id !== resume.allocationId ||
    old.generation !== resume.generation ||
    old.state !== 'paused' ||
    old.quarantinedAt ||
    old.cleanupAfter ||
    !sameSeat(old, seat) ||
    !old.diskId
  )
    throw stale()
}

function computerIdentity(old: Allocation | null) {
  return {
    template: old?.template ?? config.cloud.computer?.snapshot ?? 'fixture-v1',
    workspace: old?.workspace ?? config.cloud.computer?.workspace ?? 'fixture',
    deviceId: old?.deviceId ?? randomUUID(),
    ...(old
      ? {
          machineId: old.machineId,
          diskId: old.diskId,
          ...(old.restoredDisk ? { restoredDisk: old.restoredDisk } : {}),
          ...(old.supplierUsage ? { supplierUsage: old.supplierUsage } : {}),
          ...(old.retentionUntil ? { retentionUntil: old.retentionUntil } : {}),
        }
      : {}),
  }
}

// The caller can pass the authored Send transaction to claim capacity and park
// its message atomically. Only the outbox worker contacts the supplier.
export function claimComputer(change: Change, input: StartComputer) {
  const { revision, seconds, modelPayer, resume } = input
  const member = { teamId: change.teamId, userId: change.actorId }

  if (!quantity(seconds, 3600)) throw stale()

  return mutate(
    change,
    'computer',
    [revision, seconds, modelPayer, input.connectionId, resume?.allocationId, resume?.generation],
    async (tx) => {
      const { accounts, allocations, intervals } = cloudStore()
      const { session, now } = tx
      const { seat, account, period, noticeRevision } = await authorize(
        tx,
        member,
        revision,
        modelPayer,
      )

      if (modelPayer === 'cloud') await requireManagedCredit(tx, period)
      const connection =
        modelPayer === 'customer'
          ? await personalConnection(tx, member, input.connectionId)
          : undefined
      const old = await allocations.findOne({ ...member, live: true }, { session })

      if (resume) {
        checkResume(old, seat, resume)
        if (!config.cloud.fixtures) await requireBudget(tx)
      } else {
        if (old) throw new AppError(409, 'allocation_claimed', 'A Computer already exists')
        await claimCapacity(tx, member)
      }
      const generation = account.generation + 1
      // Never borrow time from a renewal. Crossing a boundary requires another
      // authorized generation against the next confirmed grant.
      const fundedSeconds = Math.min(
        seconds,
        Math.floor((period.end.getTime() - now.getTime()) / 1000),
      )

      if (fundedSeconds < 1) throw stale()
      const hardStop = new Date(now.getTime() + fundedSeconds * 1000)
      const deadline = new Date(Math.min(now.getTime() + SETUP_MS, hardStop.getTime()))
      const allocation: Allocation = {
        ...seat,
        _id: old?._id ?? randomUUID(),
        generation,
        periodId: period._id,
        revision,
        live: true,
        state: 'provisioning',
        desired: 'running',
        ...computerIdentity(old),
        ...(modelPayer === 'cloud' ? { noticeRevision } : {}),
        supplierKey: randomUUID(),
        modelPayer,
        ...(connection ? { connection } : {}),
        deadline,
        hardStop,
      }
      const operationId = randomUUID()
      const hold = await reserve(tx, period, {
        operationId,
        amount: fundedSeconds,
        unit: 'computer_seconds',
        deadline: hardStop,
        generation,
        fence: generation,
      })

      await accounts.updateOne({ _id: account._id }, { $inc: { generation: 1 } }, { session })
      if (old) await allocations.replaceOne({ _id: old._id }, allocation, { session })
      else await allocations.insertOne(allocation, { session })
      await intervals.insertOne(
        {
          ...member,
          _id: operationId,
          allocationId: allocation._id,
          generation,
          holdId: hold._id,
          requestedAt: now,
          cutoff: hardStop,
          open: true,
        },
        { session },
      )
      await emit(tx, seat, old ? 'resume' : 'provision', allocation._id, generation)

      return { id: allocation._id, revision: generation }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}

export async function allocationFor(
  tx: Transaction,
  member: Member,
  id: string,
  generation: number | undefined,
) {
  if (generation === undefined) throw stale()
  const allocation = await cloudStore().allocations.findOne(
    {
      _id: id,
      teamId: member.teamId,
      userId: member.userId,
      generation,
      live: true,
    },
    { session: tx.session },
  )

  if (!allocation) throw unavailable()

  return allocation
}

export function requestPause(member: Member, id: string, generation: number) {
  return cloudTransaction(async (tx) => {
    const { seat } = await currentMember(tx, member, true)
    const machine = await allocationFor(tx, seat, id, generation)

    if (!sameSeat(machine, seat)) throw unavailable()
    await stopWork(tx, member)
  })
}

export function requestDeletion(
  change: Change,
  userId: string,
  id: string,
  generation: number,
  retentionUntil: Date,
) {
  return mutate(change, 'delete', [userId, id, generation, retentionUntil], async (tx) => {
    const machine = await allocationFor(tx, { teamId: change.teamId, userId }, id, generation)

    if (
      machine.state !== 'paused' ||
      !machine.machineId ||
      !Number.isFinite(retentionUntil.getTime()) ||
      retentionUntil > tx.now
    )
      throw stale()
    await cloudStore().allocations.updateOne(
      { _id: id },
      { $set: { desired: 'deleted', state: 'cleanup_pending', retentionUntil } },
      { session: tx.session },
    )
    await emit(tx, machine, 'delete', id, generation)

    return { id, revision: generation }
  })
}
