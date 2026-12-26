import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { recordBudget, requireBudget } from '@/lib/cloud-admin/budget'
import { openIncident, alertFailedNotices } from '@/lib/cloud-admin/incidents'
import { enforce } from '@/lib/cloud-admin/policy'
import { verifyConnection } from '@/lib/entitlements/model'
import { authorize, sameSeat } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { isCloud } from '@/lib/instance/cloud'
import { logError } from '@/lib/observability'

import { closeHold, markPending } from './holds'
import { accumulate, available, emptyBalance, expire } from './journal'
import { consumeEvent, markCommandPending } from './outbox'
import { activeRun } from './runs'
import { revokeRemovedSeat, stopRun, stopWork, suspendAccount } from './stop'

import type { Allocation, Balance } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export async function verifyBalance(id: string) {
  return cloudTransaction((tx) => verifySnapshot(tx, id))
}

export async function verifySnapshot({ session }: Transaction, id: string) {
  const { buckets, journal, holds } = cloudStore()
  const bucket = await buckets.findOne({ _id: id }, { session })

  if (!bucket) throw new Error('Cloud balance unavailable')
  const rebuilt = emptyBalance()

  for await (const entry of journal.find({ bucketId: id }, { session })) accumulate(rebuilt, entry)
  let reserved = 0

  for await (const hold of holds.find(
    { bucketId: id, state: { $in: ['reserved', 'dispatching', 'pending'] } },
    { session },
  ))
    reserved += hold.amount

  const matches =
    reserved === rebuilt.held &&
    available(rebuilt) >= 0 &&
    (Object.keys(rebuilt) as (keyof Balance)[]).every((k) => rebuilt[k] === bucket[k])

  return { matches, rebuilt, reserved }
}

export async function reconcileBalances() {
  const { buckets, accounts } = cloudStore()
  const mismatches: string[] = []

  for await (const bucket of buckets.find({})) {
    if ((await verifyBalance(bucket._id)).matches) continue
    mismatches.push(bucket._id)
    await cloudTransaction((tx) =>
      openIncident(tx, bucket, bucket._id, { kind: 'ledger_mismatch' }),
    )
    const account = await accounts.findOne({ _id: bucket.teamId, suspended: false })

    if (account)
      await suspendAccount(
        {
          teamId: bucket.teamId,
          actorId: 'system',
          key: `${bucket._id}.${String(bucket.revision)}`,
          reason: 'ledger_mismatch',
        },
        account.revision,
      )
  }

  return mismatches
}

async function invalidMachine(tx: Transaction, machine: Allocation) {
  if (
    machine.hardStop <= tx.now ||
    machine.state === 'unknown' ||
    (machine.state === 'provisioning' &&
      (machine.deadline <= tx.now || (!machine.machineId && !config.cloud.provisioning)))
  )
    return true
  try {
    if (machine.state === 'provisioning' && !machine.machineId) {
      await enforce(tx, machine, 'provisioning')
      await requireBudget(tx)
    }
    const { seat, period } = await authorize(tx, machine, machine.revision, machine.modelPayer)

    await verifyConnection(tx, machine)

    return !sameSeat(machine, seat) || period._id !== machine.periodId
  } catch (error) {
    if (error instanceof AppError) return true
    throw error
  }
}

async function recoverMachines(restart: boolean) {
  const { allocations, events, runs } = cloudStore()

  for await (const row of events.find({
    state: 'dispatching',
    ...(!restart && { leaseUntil: { $lte: new Date() } }),
  })) {
    await cloudTransaction((tx) => markCommandPending(tx, row))
  }
  for await (const row of runs.find({ state: 'active' })) {
    await cloudTransaction(async (tx) => {
      const run = await runs.findOne({ _id: row._id, state: 'active' }, { session: tx.session })

      if (!run) return
      if (!restart) {
        try {
          await activeRun(tx, { ...run, runId: run._id })

          return
        } catch (error) {
          if (!(error instanceof AppError)) throw error
        }
      }
      await stopRun(tx, run)
    })
  }
  for await (const row of allocations.find({ live: true, desired: 'running' })) {
    await cloudTransaction(async (tx) => {
      const machine = await allocations.findOne(
        { _id: row._id, generation: row.generation, desired: 'running' },
        { session: tx.session },
      )

      if (machine && (restart || (await invalidMachine(tx, machine)))) await stopWork(tx, machine)
    })
  }
}

async function recoverFunds() {
  const { holds, buckets } = cloudStore()
  const now = new Date()

  for await (const row of holds.find({
    $or: [
      { state: { $in: ['reserved', 'dispatching'] }, deadline: { $lte: now } },
      { state: 'pending', pendingUntil: { $lte: now } },
    ],
  })) {
    await cloudTransaction(async (tx) => {
      const hold = await holds.findOne({ _id: row._id, state: row.state }, { session: tx.session })

      if (!hold) return
      if (hold.state === 'reserved') await closeHold(tx, hold, { kind: 'released' })
      if (hold.state === 'dispatching') await markPending(tx, hold)
      if (hold.state === 'pending') await closeHold(tx, hold, { kind: 'lost' })
    })
  }
  for await (const row of buckets.find({ end: { $lte: now } })) {
    if (!available(row)) continue
    await cloudTransaction(async (tx) => {
      const bucket = await buckets.findOne({ _id: row._id }, { session: tx.session })

      if (bucket) await expire(tx, bucket)
    })
  }
}

export async function recoverCloud(restart = false) {
  if (!isCloud()) return
  const { accounts, events, activity } = cloudStore()

  for await (const account of accounts.find({
    authority: 'cloud',
    suspended: false,
    seat: { $exists: true },
  })) {
    if (account.seat) await revokeRemovedSeat(account._id, account.seat.userId, true)
  }
  await recoverMachines(restart)
  await recoverFunds()
  await cloudTransaction(alertFailedNotices)
  if (config.cloud.budget) await cloudTransaction((tx) => recordBudget(tx))
  const pending = events
    .find({
      state: 'queued',
      kind: { $in: ['access', 'grant', 'revoked', 'usage', 'incident', 'refund'] },
    })
    .sort({ at: 1 })
    .limit(200)

  for await (const row of pending) {
    await consumeEvent(
      row._id,
      'activity',
      async ({ session }, { _id, teamId, userId, kind, at, target }) => {
        await activity.insertOne({ _id, teamId, userId, kind, at, target }, { session })
      },
    )
  }
}

export async function checkLedger() {
  const mismatches = await reconcileBalances()
  const consistent = await cloudTransaction(async ({ session }) => {
    const { allocations, fleet } = cloudStore()
    const counter = await fleet.findOne({ _id: 'personal' }, { session })
    const live = await allocations.countDocuments({ live: true }, { session })

    return live === (counter?.claimed ?? 0)
  })

  if (mismatches.length || !consistent) throw new Error('Cloud ledger reconciliation failed')
}

export async function startCloudRecovery() {
  if (!isCloud()) return () => Promise.resolve()
  // Single replica: no running lease survives process replacement.
  await recoverCloud(true)
  await checkLedger()
  const { startComputerWorker } = await import('@/lib/cloud-compute/worker')
  const stopWorker = startComputerWorker()
  const stopPolar = config.cloud.payments
    ? (await import('@/lib/polar/recovery')).startPolarRecovery()
    : undefined
  let lastCheck = Date.now()
  let active: Promise<void> | undefined

  async function sweep() {
    await recoverCloud()
    if (Date.now() - lastCheck < 86_400_000) return
    await checkLedger()
    lastCheck = Date.now()
  }
  const timer = setInterval(() => {
    if (!active)
      active = sweep()
        .catch((error: unknown) => {
          logError('cloud.recovery_failed', error)
        })
        .finally(() => {
          active = undefined
        })
  }, 30_000)

  return async () => {
    clearInterval(timer)
    await Promise.all([active, stopWorker(), stopPolar?.()])
  }
}
