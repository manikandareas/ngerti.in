import { randomUUID } from 'node:crypto'

import { accountForUpdate, saveAccount } from '@/lib/billing/grants'
import { emit, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { stale, unavailable } from '@/lib/entitlements/scope'

import { available, expire, post, quantity } from './journal'
import { stopWork } from './stop'

import type { Change } from '@/lib/billing/mutation'

export function reverseDebit(change: Change, debitId: string, amount: number) {
  return mutate(change, 'reverse', [debitId, amount], async (tx) => {
    const { session } = tx
    const { journal, buckets, periods } = cloudStore()
    const { teamId } = change
    const debit = await journal.findOne({ teamId, _id: debitId, kind: 'debit' }, { session })

    if (!debit || !quantity(amount)) throw unavailable()
    const bucket = await buckets.findOne({ _id: debit.bucketId }, { session })
    const period = await periods.findOne({ _id: debit.periodId }, { session })

    if (!bucket || !period || period.refundId) throw stale()
    const prior = await journal
      .find({ bucketId: bucket._id, kind: 'reverse', sourceId: debitId }, { session })
      .toArray()

    if (prior.reduce((total, item) => total + item.amount, amount) > debit.amount) throw stale()
    const id = randomUUID()

    await post(tx, bucket, {
      operationId: id,
      kind: 'reverse',
      amount,
      sourceId: debitId,
      sponsored: debit.sponsored,
    })
    await expire(tx, bucket)
    await emit(tx, bucket, 'usage', id)

    return { id, revision: bucket.revision }
  })
}

export function freezePeriod(
  change: Change,
  periodId: string,
  revision: number,
  reason: 'refund' | 'dispute',
) {
  return mutate(change, 'freeze', [periodId, revision, reason], async (tx) => {
    const { periods } = cloudStore()
    const { teamId } = change
    const account = await accountForUpdate(tx, teamId, revision)
    const period = await periods.findOneAndUpdate(
      { _id: periodId, teamId, frozen: { $exists: false } },
      { $set: { frozen: reason } },
      { session: tx.session },
    )

    if (!period) throw unavailable()
    await saveAccount(tx, account)
    await stopWork(tx, period, periodId)
    await emit(tx, period, 'incident', periodId)

    return { id: periodId, revision: account.revision }
  })
}

// Only reverses unused service units. Cash refund and processor evidence are separate.
export function reverseUnused(change: Change, periodId: string, refundId: string) {
  return mutate(change, 'refund', [periodId, refundId], async (tx) => {
    const { periods, buckets } = cloudStore()
    const { teamId } = change
    const { session } = tx
    const period = await periods.findOne(
      { _id: periodId, teamId, frozen: { $exists: true } },
      { session },
    )

    if (!period || period.refundId || !refundId) throw stale()
    const balances = await buckets.find({ periodId }, { session }).toArray()

    if (balances.length !== 2 || balances.some((b) => b.held > 0)) throw stale()
    for (const bucket of balances) {
      await expire(tx, bucket)
      await post(tx, bucket, {
        operationId: refundId,
        kind: 'refund',
        amount: available(bucket),
        sourceId: period.sourceId,
      })
    }
    await periods.updateOne({ _id: periodId }, { $set: { refundId } }, { session })
    await emit(tx, period, 'refund', periodId)

    return { id: refundId, revision: 1 }
  })
}
