import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { prepareControls } from '@/lib/cloud-admin/store'
import { prepareExitStorage } from '@/lib/cloud-compute/exit/store'
import { prepareComputerStorage } from '@/lib/cloud-compute/store'
import { db, mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { setupDownloadExpiry } from '@/lib/file-transfer/cloud-links'
import { isCloud } from '@/lib/instance/cloud'

import { cloudStore } from './records'

import type { ClientSession } from 'mongodb'

export type Transaction = { session: ClientSession; now: Date }

export async function cloudTransaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  if (!isCloud()) throw new AppError(404, 'not_found', 'Cloud is unavailable')
  const execute = () =>
    mongo.withSession((session) =>
      session.withTransaction(() => work({ session, now: new Date() }), {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      }),
    )

  try {
    return await execute()
  } catch (error) {
    // A simultaneous first insertion can lose a unique-key race. Re-read the
    // winning receipt in a fresh snapshot. No external calls inside either attempt.
    if (!(error instanceof MongoServerError && error.code === 11000)) throw error
    try {
      return await execute()
    } catch (retry) {
      if (retry instanceof MongoServerError && retry.code === 11000)
        throw new AppError(409, 'cloud_conflict', 'This resource has already been claimed')
      throw retry
    }
  }
}

export async function prepareCloudStorage() {
  if (!isCloud()) return
  const hello = await db().command({ hello: 1 })

  if (!hello.setName || !hello.isWritablePrimary || !hello.logicalSessionTimeoutMinutes)
    throw new Error('Cloud requires a writable replica set with transaction support')
  const store = cloudStore()
  const unique = { unique: true }
  const member = { teamId: 1, userId: 1 } as const

  await Promise.all([
    setupDownloadExpiry(),
    prepareControls(),
    prepareComputerStorage(),
    prepareExitStorage(),
    store.accounts.createIndex({ 'seat.userId': 1 }),
    store.periods.createIndex({ teamId: 1, start: 1 }, unique),
    store.periods.createIndex({ source: 1, sourceId: 1 }, unique),
    store.periods.createIndex({ refundId: 1 }, { unique: true, sparse: true }),
    store.buckets.createIndex({ periodId: 1, unit: 1 }, unique),
    store.buckets.createIndex({ end: 1 }),
    store.journal.createIndex({ ...member, at: -1, _id: -1 }),
    store.journal.createIndex({ bucketId: 1, operationId: 1, kind: 1 }, unique),
    store.holds.createIndex({ ...member, unit: 1, operationId: 1 }, unique),
    store.holds.createIndex({ state: 1, deadline: 1 }),
    store.holds.createIndex({ state: 1, pendingUntil: 1 }),
    store.holds.createIndex(
      { unit: 1, 'receipt.reference': 1 },
      {
        unique: true,
        partialFilterExpression: { 'receipt.reference': { $exists: true } },
      },
    ),
    store.holds.createIndex({ bucketId: 1, state: 1 }),
    store.holds.createIndex({ runId: 1, state: 1 }),
    store.holds.createIndex({ ...member, periodId: 1, at: -1, _id: -1 }),
    store.holds.createIndex({ supportRef: 1 }, { unique: true, sparse: true }),
    store.runs.createIndex({ ...member, periodId: 1, startedAt: -1 }),
    store.runs.createIndex(
      { ...member, streamId: 1 },
      { partialFilterExpression: { streamId: { $exists: true } }, unique: true },
    ),
    store.allocations.createIndex(member, {
      unique: true,
      partialFilterExpression: { live: true },
    }),
    store.allocations.createIndex(
      { workspace: 1, machineId: 1 },
      {
        unique: true,
        partialFilterExpression: { machineId: { $exists: true } },
      },
    ),
    store.allocations.createIndex({ supplierKey: 1 }, unique),
    store.intervals.createIndex(
      { allocationId: 1, generation: 1 },
      {
        unique: true,
        partialFilterExpression: { open: true },
      },
    ),
    store.intervals.createIndex({ holdId: 1 }, unique),
    store.runs.createIndex(
      { allocationId: 1 },
      {
        unique: true,
        partialFilterExpression: { state: { $in: ['active', 'stop_requested'] } },
      },
    ),
    store.events.createIndex({ state: 1, nextAt: 1 }),
    store.activity.createIndex({ ...member, at: -1 }),
    store.receipts.createIndex({ consumer: 1, eventId: 1 }, unique),
    store.audit.createIndex({ teamId: 1, at: -1 }),
    store.requests.createIndex(member, {
      unique: true,
      partialFilterExpression: { state: 'pending' },
    }),
    store.fleet.createIndex({ claimed: 1 }),
  ])
  // Exercise the transaction path before any job or listener can take work.
  await cloudTransaction(async ({ session }) => {
    await store.accounts.findOne({}, { session, projection: { _id: 1 } })
    if (!config.cloud.fixtures && (await store.periods.findOne({ source: 'manual' }, { session })))
      throw new Error('Synthetic grants cannot be promoted to live service')
  })
}
