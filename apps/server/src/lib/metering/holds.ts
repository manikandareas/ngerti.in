import { randomUUID } from 'node:crypto'

import { emit } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { requireBudget } from '@/lib/cloud-admin/budget'
import { supportReference } from '@/lib/cloud-admin/incidents'
import { admission, policy, spendable } from '@/lib/cloud-admin/policy'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { expire, flashTariff, PENDING_MS, post, quantity } from './journal'

import type { Hold, Member, Period, Unit } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Reservation = Pick<
  Hold,
  | 'operationId'
  | 'amount'
  | 'unit'
  | 'generation'
  | 'fence'
  | 'deadline'
  | 'runId'
  | 'requestHash'
  | 'outputLimit'
>

export function insufficient(unit: Unit, temporary: boolean) {
  if (temporary) return new AppError(409, 'usage_pending', 'Earlier usage is pending')

  return unit === 'ai_nano_usd'
    ? new AppError(403, 'managed_ai_exhausted', 'No remaining AI allowance for this request')
    : new AppError(403, 'computer_quota_reached', 'No remaining Computer time for this request')
}

export async function requireManagedCredit(
  tx: Transaction,
  period: Period,
  minimum = flashTariff(0, 1, 1),
) {
  const ai = await cloudStore().buckets.findOne(
    {
      periodId: period._id,
      teamId: period.teamId,
      userId: period.userId,
      unit: 'ai_nano_usd',
    },
    { session: tx.session },
  )

  const limits = await policy(tx, period.teamId)
  const left = ai ? spendable(ai, limits) : 0

  if (!ai || left < minimum)
    throw insufficient(
      'ai_nano_usd',
      Boolean(ai && spendable({ ...ai, held: 0 }, limits) >= minimum),
    )

  return left
}

// The single included bucket per unit is the complete funding split for v1.
// Call only inside an authorized action's transaction.
export async function reserve(tx: Transaction, period: Period, input: Reservation) {
  const { teamId, userId } = period
  const { session, now } = tx
  const { buckets, holds } = cloudStore()
  const { operationId, unit, amount, deadline } = input

  if (
    !quantity(amount) ||
    !Number.isFinite(deadline.getTime()) ||
    deadline <= now ||
    deadline > period.end ||
    period.start > now ||
    period.frozen
  )
    throw stale()
  const bucket = await buckets.findOne({ teamId, userId, periodId: period._id, unit }, { session })

  if (!bucket) throw unavailable()
  const limits = await admission(
    tx,
    period,
    unit === 'ai_nano_usd' ? 'ai' : 'all',
    `reserve_${unit}`,
  )

  if (spendable(bucket, limits) < amount)
    throw insufficient(unit, spendable({ ...bucket, held: 0 }, limits) >= amount)
  if (bucket.unlimited)
    await requireBudget(tx, {
      start: now,
      end: deadline,
      ai: unit === 'ai_nano_usd' ? amount : 0,
      seconds: unit === 'computer_seconds' ? amount : 0,
    })
  const hold: Hold = {
    ...input,
    _id: randomUUID(),
    teamId,
    userId,
    periodId: period._id,
    supportRef: supportReference(),
    bucketId: bucket._id,
    ...(bucket.unlimited && { sponsored: true }),
    at: now,
    state: 'reserved',
  }

  await holds.insertOne(hold, { session })
  await post(tx, bucket, { operationId, kind: 'hold', amount, sponsored: hold.sponsored })

  return hold
}

export function terminal(hold: Hold) {
  return hold.state === 'settled' || hold.state === 'released' || hold.state === 'lost'
}

function unresolvedTooLong(hold: Hold, now: Date) {
  return now.getTime() >= (hold.pendingUntil?.getTime() ?? hold.deadline.getTime() + PENDING_MS)
}

export async function markPending(tx: Transaction, hold: Hold) {
  if (terminal(hold) || hold.state === 'pending') return
  if (hold.state !== 'dispatching') throw stale()
  if (unresolvedTooLong(hold, tx.now)) {
    await closeHold(tx, hold, { kind: 'lost' })

    return
  }
  const pendingUntil = new Date(Math.min(tx.now.getTime(), hold.deadline.getTime()) + PENDING_MS)

  await cloudStore().holds.updateOne(
    { _id: hold._id },
    { $set: { state: 'pending', pendingUntil } },
    { session: tx.session },
  )
  await emit(tx, hold, 'incident', hold._id)
}

type Outcome =
  { kind: 'lost' | 'released' } | { kind: 'settled'; receipt: NonNullable<Hold['receipt']> }

function validateReceipt(tx: Transaction, hold: Hold, receipt: Hold['receipt']) {
  if (
    receipt &&
    (!receipt.reference ||
      !Number.isFinite(receipt.at.getTime()) ||
      receipt.at < hold.at ||
      receipt.at > tx.now)
  )
    throw stale()

  if (receipt?.tokens !== undefined) quantity(receipt.tokens)
  if (receipt?.supplierNanoUsd !== undefined) quantity(receipt.supplierNanoUsd)
}

function settlement(tx: Transaction, hold: Hold, outcome: Outcome) {
  if (outcome.kind === 'released' && hold.state !== 'reserved') throw stale()
  const late = hold.state !== 'reserved' && unresolvedTooLong(hold, tx.now)

  if (outcome.kind === 'lost' && !late) throw stale()
  // A delayed sweeper cannot extend the window in which a customer may be charged.
  const state = late ? 'lost' : outcome.kind
  const receipt = outcome.kind === 'settled' ? outcome.receipt : undefined

  validateReceipt(tx, hold, receipt)
  const actual = quantity(receipt?.actual ?? 0)
  const charged = late ? 0 : Math.min(actual, hold.amount)

  return { state, receipt, actual, charged }
}

export async function closeHold(tx: Transaction, hold: Hold, outcome: Outcome) {
  const { holds, buckets, runs } = cloudStore()
  const { session } = tx

  if (terminal(hold)) return hold.charged ?? 0
  const { state, receipt, actual, charged } = settlement(tx, hold, outcome)
  const bucket = await buckets.findOne({ _id: hold.bucketId, periodId: hold.periodId }, { session })

  if (!bucket) throw unavailable()

  const update = await holds.updateOne(
    { _id: hold._id, state: hold.state },
    {
      $set: { state, charged, ...(receipt ? { receipt } : {}) },
    },
    { session },
  )

  if (!update.matchedCount) throw stale()
  if (charged)
    await post(tx, bucket, {
      operationId: hold.operationId,
      kind: 'debit',
      amount: charged,
      sponsored: hold.sponsored,
    })
  if (hold.amount > charged)
    await post(tx, bucket, {
      operationId: hold.operationId,
      kind: 'release',
      sponsored: hold.sponsored,
      amount: hold.amount - charged,
    })
  // A missing reading has no known dollar value. Never turn it into a debit.
  if (actual > charged || state === 'lost')
    await post(tx, bucket, {
      operationId: hold.operationId,
      kind: 'loss',
      amount: actual - charged,
    })
  if (actual > charged || state === 'lost' || receipt?.exceededLimit)
    await emit(tx, hold, 'incident', hold._id)
  if (hold.runId)
    await runs.updateOne(
      { _id: hold.runId, fence: hold.fence },
      { $inc: { spent: charged } },
      { session },
    )
  await expire(tx, bucket)
  await emit(tx, hold, 'usage', hold._id)

  return charged
}

export type Claim = Member & Pick<Hold, 'generation' | 'fence'> & { holdId: string }

export async function claimedHold(
  tx: Transaction,
  { holdId, teamId, userId, generation, fence }: Claim,
) {
  const hold = await cloudStore().holds.findOne(
    { _id: holdId, teamId, userId, generation, fence },
    { session: tx.session },
  )

  if (!hold) throw unavailable()

  return hold
}

type Receipt = NonNullable<Hold['receipt']>

// A retry can observe the same receipt at a different time.
function sameReceipt(a: Receipt, b: Receipt) {
  return (
    a.reference === b.reference &&
    a.actual === b.actual &&
    a.tokens === b.tokens &&
    a.model === b.model &&
    a.exceededLimit === b.exceededLimit &&
    a.tariff === b.tariff &&
    a.supplierNanoUsd === b.supplierNanoUsd &&
    sameUsage(a.usage, b.usage)
  )
}

function sameUsage(a: Receipt['usage'], b: Receipt['usage']) {
  return a?.cached === b?.cached && a?.uncached === b?.uncached && a?.output === b?.output
}

// Receipts are internal observations. A stopped or removed member must still
// have a pending hold resolved in its original period.
export function settleCall(claim: Claim, receipt?: Receipt) {
  return cloudTransaction(async (tx) => {
    const hold = await claimedHold(tx, claim)

    if (hold.unit !== 'ai_nano_usd' || hold.state === 'reserved') throw stale()
    if (terminal(hold)) {
      if (hold.receipt && receipt && !sameReceipt(hold.receipt, receipt))
        throw new AppError(409, 'receipt_conflict', 'Usage already settled with different evidence')

      return hold.charged
    }
    if (!receipt) {
      if (unresolvedTooLong(hold, tx.now)) return closeHold(tx, hold, { kind: 'lost' })
      await markPending(tx, hold)

      return null
    }

    return closeHold(tx, hold, { kind: 'settled', receipt })
  })
}
