import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { digest, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { requireBudget } from '@/lib/cloud-admin/budget'
import { supportReference } from '@/lib/cloud-admin/incidents'
import { allowance, enforce } from '@/lib/cloud-admin/policy'
import { authorize, currentMember, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { managedCatalog } from '@/lib/managed-ai/catalog'
import { claimComputer } from '@/lib/metering/allocations'
import { insufficient, requireManagedCredit } from '@/lib/metering/holds'

import { operations, parked, waiting } from './store'

import type { Operation, Parked } from './store'
import type { Allocation, Member, Period, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Start = {
  source: Operation['source']
  revision?: number
  version?: string
  connectionId?: string
  allocationId?: string
  generation?: number
}
type Context = {
  tx: Transaction
  machine: Allocation
  operation: Operation
}
type Attach = (ctx: Context) => Promise<Pick<Parked, 'message' | 'post'>>
const unavailableComputer = () =>
  new AppError(409, 'cloud_capacity_unavailable', 'Your private Computer is unavailable.')

async function duration(tx: Transaction, period: Period) {
  const limits = await enforce(tx, period, 'provisioning')
  const bucket = await cloudStore().buckets.findOne(
    { periodId: period._id, unit: 'computer_seconds' },
    { session: tx.session },
  )

  if (!bucket) throw unavailable()
  const seconds = Math.min(
    3600,
    allowance(bucket, limits),
    Math.floor((period.end.getTime() - tx.now.getTime()) / 1000),
  )

  if (seconds < 1) throw insufficient('computer_seconds', bucket.held > 0)
  if (!config.cloud.fixtures && seconds < 120) throw insufficient('computer_seconds', false)

  return seconds
}

function validTarget(old: Allocation | null, intent: Start) {
  if (intent.source !== 'manual') return
  if (!old && intent.allocationId === undefined && intent.generation === undefined) return
  if (
    old?.state === 'paused' &&
    old._id === intent.allocationId &&
    old.generation === intent.generation
  )
    return
  throw stale()
}

function requireRunning(old: Allocation, now: Date, revision: number, period: Period) {
  if (
    old.desired !== 'running' ||
    old.revision !== revision ||
    old.periodId !== period._id ||
    old.hardStop <= now ||
    !['ready', 'running', 'provisioning'].includes(old.state)
  )
    throw unavailableComputer()
}

function selectedOffer(seat: Seat, intent: Start) {
  const offer = managedCatalog(seat)

  if (
    !offer ||
    (intent.version !== undefined && offer.version !== intent.version) ||
    (intent.connectionId !== undefined && offer.connectionId !== intent.connectionId)
  )
    throw stale()

  return offer
}

async function acquire(
  tx: Transaction,
  seat: Seat,
  period: Period,
  revision: number,
  intent: Start,
) {
  const { allocations } = cloudStore()
  const opts = { session: tx.session }
  const old = await allocations.findOne(
    { teamId: seat.teamId, userId: seat.userId, live: true },
    opts,
  )

  if (!config.cloud.provisioning) throw unavailableComputer()
  validTarget(old, intent)
  if (
    old &&
    (!sameSeat(old, seat) || old.quarantinedAt || old.cleanupAfter || old.modelPayer === 'customer')
  )
    throw unavailableComputer()
  if (old && old.state !== 'paused') {
    requireRunning(old, tx.now, revision, period)

    return old
  }
  const seconds = await duration(tx, period)

  await requireBudget(tx)
  const { id } = await claimComputer(
    {
      teamId: seat.teamId,
      actorId: seat.userId,
      key: randomUUID(),
      reason: 'private_start',
      transaction: tx,
    },
    {
      seconds,
      revision,
      modelPayer: intent.source === 'manual' ? 'none' : 'cloud',
      ...(old ? { resume: { allocationId: old._id, generation: old.generation } } : {}),
    },
  )
  const machine = await allocations.findOne({ _id: id, live: true, ...seat }, opts)

  if (!machine) throw stale()

  return machine
}

function changedNotice(machine: Allocation, revision: number) {
  return machine.noticeRevision !== undefined && machine.noticeRevision !== revision
}

async function claim(tx: Transaction, member: Member, intent: Start) {
  const { session } = tx
  const { accounts, allocations } = cloudStore()
  const account = await accounts.findOne({ _id: member.teamId }, { session })

  if (!account) throw unavailable()
  const revision = intent.revision ?? account.revision
  const manual = intent.source === 'manual'
  const { seat, period, noticeRevision } = await authorize(
    tx,
    member,
    revision,
    manual ? 'none' : 'cloud',
  )
  const offer = selectedOffer(seat, intent)

  if (!manual) await requireManagedCredit(tx, period)
  const machine = await acquire(tx, seat, period, revision, intent)

  if (machine.version && machine.version !== offer.version) throw stale()
  if (!manual && changedNotice(machine, noticeRevision)) throw stale()
  if (!manual || !machine.version) {
    const updated = await allocations.updateOne(
      { _id: machine._id, generation: machine.generation, desired: 'running' },
      {
        $set: {
          version: offer.version,
          ...(!manual ? { modelPayer: 'cloud' as const, noticeRevision } : {}),
        },
      },
      { session },
    )

    if (!updated.matchedCount) throw stale()
    machine.version = offer.version
    if (!manual) machine.modelPayer = 'cloud'
  }
  const operation: Operation = {
    ...seat,
    _id: randomUUID(),
    source: intent.source,
    ref: supportReference(),
    state: 'accepted',
    notify: false,
    createdAt: tx.now,
    changedAt: tx.now,
    deadline: machine.state === 'provisioning' ? machine.deadline : machine.hardStop,
    allocationId: machine._id,
    generation: machine.generation,
    revision,
    version: offer.version,
    connectionId: offer.connectionId,
    noticeRevision,
  }

  return { tx, machine, operation }
}

export function acceptStart(
  member: Member,
  key: string,
  intent: Start,
  fingerprint: unknown,
  attach?: Attach,
) {
  const { teamId, userId: actorId } = member

  return mutate(
    { teamId, actorId, key, reason: intent.source },
    `start_${intent.source}`,
    [fingerprint],
    async (tx) => {
      const ctx = await claim(tx, member, intent)
      const { operation: op } = ctx
      const opts = { session: tx.session }

      if (
        (await operations().countDocuments(
          { teamId, userId: actorId, state: { $in: waiting } },
          { ...opts, limit: 25 },
        )) >= 25
      )
        throw new AppError(429, 'cloud_queue_full', 'Wait for another request to finish.')
      if (attach) {
        const entry = await attach(ctx)

        if (!op.targetId || !op.messageId) throw stale()
        await parked().insertOne(
          {
            _id: op._id,
            teamId,
            userId: actorId,
            joinedAt: op.joinedAt,
            targetId: op.targetId,
            ...entry,
          },
          opts,
        )
      } else if (intent.source !== 'manual') throw stale()
      await operations().insertOne(op, opts)

      return { id: op._id, revision: op.generation }
    },
    async (tx, receipt) => {
      const { seat } = await currentMember(tx, member)

      if (
        receipt &&
        !(await operations().findOne({ ...seat, _id: receipt.id }, { session: tx.session }))
      )
        throw unavailable()
    },
  )
}

export function authoredKey(sessionId: string, id: string) {
  if (!id || id.length > 128) throw stale()

  return digest(sessionId, id)
}
