import { randomUUID } from 'node:crypto'

import { cloudStore } from '@/lib/billing/records'
import { stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import type { Balance, Bucket, Entry, Period, Unit } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const CREDIT = 10_000_000
export const MAX_CREDITS = 150
export const MAX_SECONDS = 60 * 3600
export const PENDING_MS = 24 * 3600_000
export const MAX_RUN_AI = 10 * CREDIT

export function quantity(value: number, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max)
    throw new AppError(400, 'invalid_quantity', 'Expected a bounded non-negative integer')

  return value
}

export function flashTariff(cached: number, uncached: number, output: number) {
  return quantity(quantity(cached) * 6 + quantity(uncached) * 300 + quantity(output) * 1200)
}

export const emptyBalance = (): Balance => ({
  included: 0,
  held: 0,
  debited: 0,
  expired: 0,
  reversed: 0,
  refunded: 0,
})

export function posted(b: Balance) {
  return b.included + b.reversed - b.debited - b.expired - b.refunded
}

export const available = (b: Balance) => posted(b) - b.held

// Unlimited charges stay in the journal and supplier budget. They do not
// consume a later finite allowance or trigger its low-balance warnings.
export const finiteIncluded = (b: Balance) => b.included - (b.unlimitedSpent ?? 0)
export const finiteSpent = (b: Balance) => b.debited - b.reversed - (b.unlimitedSpent ?? 0)

export function usagePercent(b: Balance) {
  const included = finiteIncluded(b)

  return included ? Math.floor((100 * finiteSpent(b)) / included) : 0
}

const thresholds = [80, 95, 100]

export function currentThreshold(b: Bucket) {
  if (b.unlimited) return null
  const used = usagePercent(b)

  return thresholds.findLast((percent) => used >= percent) ?? null
}

type Posting = Pick<Entry, 'kind' | 'amount' | 'sponsored'>

export function accumulate(b: Balance, { kind, amount, sponsored }: Posting) {
  quantity(amount)
  switch (kind) {
    case 'grant':
      b.included += amount
      break
    case 'hold':
      // Unlimited use is funded per reservation. Only confirmed usage stays
      // committed, even if the owner switches back to a finite allowance.
      if (sponsored) b.included += amount
      b.held += amount
      break
    case 'release':
      if (sponsored) b.included -= amount
      b.held -= amount
      break
    case 'debit':
      if (sponsored) b.unlimitedSpent = (b.unlimitedSpent ?? 0) + amount
      b.held -= amount
      b.debited += amount
      break
    case 'expire':
      b.expired += amount
      break
    case 'reverse':
      if (sponsored) {
        b.included -= amount
        b.unlimitedSpent = (b.unlimitedSpent ?? 0) - amount
      }
      b.reversed += amount
      break
    case 'refund':
      b.refunded += amount
      break
    case 'loss':
      break
  }
}

// Only confirmed debits count. Reversals and later re-crossings do not
// issue the same period notification a second time.
function recordThresholds(bucket: Bucket, at: Date) {
  const used = usagePercent(bucket)

  for (const percent of thresholds) {
    if (used < percent) break
    bucket.thresholds ??= []
    const recorded = bucket.thresholds

    if (!recorded.some((item) => item.percent === percent)) recorded.push({ percent, at })
  }
}

export async function post(
  tx: Transaction,
  bucket: Bucket,
  {
    operationId,
    kind,
    amount,
    sourceId,
    sponsored,
  }: Posting & Pick<Entry, 'operationId' | 'sourceId'>,
) {
  const { journal, buckets } = cloudStore()
  const { teamId, userId, periodId, unit, revision } = bucket

  accumulate(bucket, { kind, amount, sponsored })
  quantity(bucket.included)
  quantity(bucket.unlimitedSpent ?? 0, bucket.debited - bucket.reversed)
  if (available(bucket) < 0 || bucket.held < 0 || bucket.reversed > bucket.debited)
    throw new AppError(409, 'invalid_balance', 'Posting exceeds the balance')
  if (kind === 'debit' && !bucket.unlimited && !sponsored) recordThresholds(bucket, tx.now)
  bucket.revision++
  const saved = await buckets.replaceOne({ _id: bucket._id, revision }, bucket, {
    session: tx.session,
  })

  if (!saved.matchedCount) throw stale()
  await journal.insertOne(
    {
      _id: randomUUID(),
      at: tx.now,
      teamId,
      userId,
      periodId,
      unit,
      bucketId: bucket._id,
      operationId,
      kind,
      amount,
      ...(sponsored && { sponsored }),
      ...(sourceId ? { sourceId } : {}),
    },
    { session: tx.session },
  )
}

export async function grantBucket(
  tx: Transaction,
  period: Period,
  unit: Unit,
  amount: number,
  unlimited = false,
) {
  const bucket: Bucket = {
    ...emptyBalance(),
    _id: randomUUID(),
    teamId: period.teamId,
    userId: period.userId,
    periodId: period._id,
    unit,
    ...(unlimited && { unlimited: true }),
    end: period.end,
    revision: 0,
  }

  await cloudStore().buckets.insertOne(bucket, { session: tx.session })
  await post(tx, bucket, {
    operationId: period._id,
    kind: 'grant',
    amount,
    sourceId: period.sourceId,
  })
}

export async function expire(tx: Transaction, bucket: Bucket) {
  if (bucket.end <= tx.now && available(bucket) > 0)
    await post(tx, bucket, { operationId: randomUUID(), kind: 'expire', amount: available(bucket) })
}
