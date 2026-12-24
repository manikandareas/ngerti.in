import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { requireBudget } from '@/lib/cloud-admin/budget'
import { admission } from '@/lib/cloud-admin/policy'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { claimedHold, insufficient, requireManagedCredit, reserve } from './holds'
import { flashTariff, MAX_RUN_AI, quantity } from './journal'
import { activeRun } from './runs'

import type { Claim } from './holds'
import type { Lease } from './runs'

export function reserveCall(
  lease: Lease,
  callId: string,
  fingerprint: string,
  {
    inputLimit,
    outputLimit,
    minimumOutput = outputLimit,
  }: {
    inputLimit: number
    outputLimit: number
    minimumOutput?: number
  },
) {
  const minimum = flashTariff(0, quantity(inputLimit, 128000), quantity(minimumOutput, 16000))

  if (
    !inputLimit ||
    !minimumOutput ||
    minimumOutput > quantity(outputLimit, 16000) ||
    !callId ||
    !fingerprint
  )
    throw stale()
  const operationId = digest(lease.runId, callId)

  return cloudTransaction(async (tx) => {
    const { run, period } = await activeRun(tx, lease)

    if (run.binding.payer !== 'cloud') throw unavailable()
    const { holds, runs } = cloudStore()
    const { session } = tx
    const old = await holds.findOne({ runId: run._id, operationId }, { session })
    const requestHash = digest(fingerprint, inputLimit, outputLimit, minimumOutput)

    if (old) {
      if (old.requestHash !== requestHash)
        throw new AppError(409, 'idempotency_conflict', 'The request has changed')

      return old
    }
    if (run.spent + minimum > MAX_RUN_AI)
      throw new AppError(403, 'run_limit_reached', 'Run allowance reached')
    if (
      await holds.findOne(
        { runId: run._id, state: { $in: ['reserved', 'dispatching', 'pending'] } },
        { session },
      )
    )
      throw insufficient('ai_nano_usd', true)

    const budget = Math.min(MAX_RUN_AI - run.spent, await requireManagedCredit(tx, period, minimum))
    const output = Math.min(
      outputLimit,
      Math.floor((budget - flashTariff(0, inputLimit, 0)) / flashTariff(0, 0, 1)),
    )

    // A later, smaller request can still fit before the lease is released.
    if (run.refusal)
      await runs.updateOne({ _id: run._id }, { $unset: { refusal: '' } }, { session })

    return reserve(tx, period, {
      operationId,
      requestHash,
      unit: 'ai_nano_usd',
      amount: flashTariff(0, inputLimit, output),
      outputLimit: output,
      runId: run._id,
      generation: run.generation,
      fence: run.fence,
      deadline: run.cutoff,
    })
  })
}

// Only a true result allows the adapter to send. Retrying never sends twice.
export function dispatchCall(claim: Claim & Lease) {
  return cloudTransaction(async (tx) => {
    const { run } = await activeRun(tx, claim)
    const hold = await claimedHold(tx, claim)

    if (hold.runId !== run._id || hold.unit !== 'ai_nano_usd' || hold.deadline <= tx.now)
      throw stale()
    if (hold.state !== 'reserved') return false
    await admission(tx, run, 'ai', 'dispatch_model')
    await requireBudget(tx)
    const result = await cloudStore().holds.updateOne(
      { _id: hold._id, state: 'reserved' },
      { $set: { state: 'dispatching', dispatchedAt: tx.now } },
      { session: tx.session },
    )

    return result.modifiedCount === 1
  })
}
