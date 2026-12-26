// A two-process restore drill on the throwaway replica set in deploy/cloud/verify.sh.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { config } from '../src/config'
import { cloudStore } from '../src/lib/billing/records'
import { cloudTransaction, prepareCloudStorage } from '../src/lib/billing/storage'
import { enabled, startFixture } from '../src/lib/cloud-admin/fixture.test-support'
import { openIncident } from '../src/lib/cloud-admin/incidents'
import { adminStore } from '../src/lib/cloud-admin/store'
import { acceptStart } from '../src/lib/cloud-compute/admission'
import { account, client } from '../src/lib/cloud-compute/fixture.test-support'
import { fenceRestoredApplication } from '../src/lib/cloud-compute/restored-application'
import { operations } from '../src/lib/cloud-compute/store'
import { closeDb, connectDb, db } from '../src/lib/db'
import { claimCommand } from '../src/lib/metering/outbox'

assert(enabled && config.nodeEnv === 'test' && !config.cloud.computer)

async function seed() {
  await startFixture()
  const { member, managedOffer } = await account()
  const owner = await client(member.userId, member.teamId)
  const result = await owner('exports', { scope: 'private_conversations' })

  assert.equal(result.status, 200)
  assert.equal(await db().collection('cloud_private_exports').countDocuments(), 1)
  const args = { source: 'manual' as const, revision: managedOffer.revision }

  await acceptStart(member, randomUUID(), args, args)
  const event = await cloudStore().events.findOne({ kind: 'provision' })

  assert(event && (await claimCommand(event._id, 'lost-worker')))
  await cloudTransaction((tx) =>
    openIncident(tx, member, 'restore-alert', { kind: 'setup_failed' }),
  )
  await assert.rejects(fenceRestoredApplication, /gates closed/)
}

async function verify() {
  assert(
    config.cloud.stopped &&
      !config.cloud.enrollment &&
      !config.cloud.managedAI &&
      !config.cloud.provisioning,
  )
  await connectDb()
  await prepareCloudStorage()
  const { events, allocations, journal, buckets, fleet } = cloudStore()
  const original = await events.findOne({ kind: 'provision', state: 'dispatching' })

  assert(original)
  const target = await allocations.findOne({ _id: original.target })

  assert(target?.supplierKey)
  const held = await buckets.findOne({ unit: 'computer_seconds' })

  assert(held && held.held > 0)
  const entries = await journal.countDocuments()

  assert(entries > 0)
  const { incidents } = adminStore()
  const queued = await incidents.findOne({ kind: 'setup_failed', ownerAlert: 'queued' })

  assert(queued)
  await fenceRestoredApplication()
  await fenceRestoredApplication()
  assert.equal((await incidents.findOne({ _id: queued._id }))?.ownerAlert, 'uncertain')
  assert.equal(await journal.countDocuments(), entries)
  assert.equal((await buckets.findOne({ _id: held._id }))?.held, held.held)
  assert.equal(
    await allocations.countDocuments({ live: true, quarantinedAt: { $exists: true } }),
    1,
  )
  assert.equal((await fleet.findOne({ _id: 'personal' }))?.claimed, 1)
  assert.equal(await operations().countDocuments({ state: 'failed', reason: 'interrupted' }), 1)
  assert.equal(await events.countDocuments({ kind: 'provision' }), 1)
  const lost = await events.findOne({ _id: original._id })

  assert.equal(lost?.state, 'pending')
  assert.equal(
    (await allocations.findOne({ _id: original.target }))?.supplierKey,
    target.supplierKey,
  )
  assert.equal(await claimCommand(original._id, 'replacement'), null)
  console.log(
    'Offline restore passed twice. One unresolved order, original hold, no sessions, links or replay.',
  )
}

try {
  if (process.argv[2] === 'seed') await seed()
  else if (process.argv[2] === 'verify') await verify()
  else throw new Error('Expected seed or verify')
} finally {
  await closeDb()
}
