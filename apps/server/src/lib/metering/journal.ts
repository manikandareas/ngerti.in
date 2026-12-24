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

export function accumulate(b: Balance, { kind, amount }: Pick<Entry, 'kind' | 'amount'>) {
  quantity(amount)
  switch (kind) {
    case 'grant':
      b.included += amount
      break
    case 'hold':
      b.held += amount
      break
    case 'release':
      b.held -= amount
      break
    case 'debit':
      b.held -= amount
      b.debited += amount
      break
    case 'expire':
      b.expired += amount
      break
    case 'reverse':
      b.reversed += amount
      break
    case 'refund':
      b.refunded += amount
      break
    case 'loss':
      break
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
  }: Pick<Entry, 'operationId' | 'kind' | 'amount' | 'sourceId'>,
) {
  const { journal, buckets } = cloudStore()
  const { teamId, userId, periodId, unit, revision } = bucket

  accumulate(bucket, { kind, amount })
  if (available(bucket) < 0 || bucket.held < 0 || bucket.reversed > bucket.debited)
    throw new AppError(409, 'invalid_balance', 'Posting exceeds the balance')
  // Only confirmed debits count. Reversals and later re-crossings do not
  // issue the same period notification a second time.
  if (kind === 'debit' && bucket.included) {
    for (const percent of [80, 95, 100]) {
      if ((bucket.debited - bucket.reversed) * 100 < percent * bucket.included) break
      bucket.thresholds ??= []
      const thresholds = bucket.thresholds

      if (!thresholds.some((item) => item.percent === percent))
        thresholds.push({ percent, at: tx.now })
    }
  }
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
      ...(sourceId ? { sourceId } : {}),
    },
    { session: tx.session },
  )
}

export async function grantBucket(tx: Transaction, period: Period, unit: Unit, amount: number) {
  const bucket: Bucket = {
    ...emptyBalance(),
    _id: randomUUID(),
    teamId: period.teamId,
    userId: period.userId,
    periodId: period._id,
    unit,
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
