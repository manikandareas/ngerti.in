import assert from 'node:assert/strict'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '../src/config'
import { summarySchema } from '../src/lib/api/cloud'
import { grantPersonal, openAccount } from '../src/lib/billing/grants'
import { cloudStore } from '../src/lib/billing/records'
import { billingInventory } from '../src/lib/billing/shadow'
import { prepareCloudStorage } from '../src/lib/billing/storage'
import { closeDb, connectDb, db } from '../src/lib/db'
import {
  createTransfer,
  finalizeTransfer,
  resolveDownloads,
} from '../src/lib/file-transfer/service'
import { checkStoredItem } from '../src/lib/file-transfer/service-shared'
import { createUserSession } from '../src/lib/identity/sessions'
import { teams, users } from '../src/lib/identity/shared'
import { assertCloudConfig } from '../src/lib/instance/cloud'
import { claimComputer } from '../src/lib/metering/allocations'
import { claimCommand } from '../src/lib/metering/outbox'
import { recoverCloud, verifyBalance } from '../src/lib/metering/recovery'
import { getStorageProvider } from '../src/lib/storage'
import { fileTransferGroups, fileTransferItems } from '../src/models'

const action = process.argv[2]
const sourceId = 'restore-drill-v1'
const email = 'restore-drill@cloud.invalid'
const sample = 'Cloud restore drill v1'

assertCloudConfig(config)
assert(config.cloud.fixtures && config.mongoDb === 'ngertiin_cloud_staging')
assert(config.fileTransfer.s3.endpoint === 'http://rustfs:9000')
assert(config.fileTransfer.s3.bucket === 'cloud-transfers')
const store = getStorageProvider()

async function seed() {
  assert(config.cloud.enrollment && config.cloud.provisioning && !config.cloud.stopped)
  const { periods, events } = cloudStore()

  assert.equal(await periods.countDocuments({ sourceId }), 0, 'Use an empty drill environment')
  assert.equal(
    await users().countDocuments(),
    0,
    'This command only seeds an empty staging database',
  )
  const user = new ObjectId()
  const team = new ObjectId()
  const now = new Date()
  const teamId = team.toHexString()
  const userId = user.toHexString()

  await users().insertOne({
    _id: user,
    email,
    name: 'Test beneficiary',
    username: 'restore-drill',
    language: 'en',
    avatarURL: '',
    createdAt: now,
    updatedAt: now,
  })
  await teams().insertOne({
    _id: team,
    name: 'Restore drill',
    avatarUrl: '',
    ownerID: user,
    contactEmails: [],
    members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: now }],
    createdAt: now,
    updatedAt: now,
  })
  const change = { teamId, actorId: 'staging', key: sourceId, reason: 'recovery_drill' }
  const account = await openAccount(change, userId)
  const grant = await grantPersonal(change, {
    revision: account.revision,
    beneficiary: userId,
    sourceId,
    credits: 100,
    seconds: 3600,
    start: now,
    end: new Date(now.getTime() + 86400000),
  })
  const claim = await claimComputer(
    { ...change, actorId: userId },
    {
      revision: grant.revision,
      seconds: 600,
      modelPayer: 'none',
    },
  )
  const event = await events.findOne({ target: claim.id, kind: 'provision' })

  assert(event && (await claimCommand(event._id, 'lost-worker')))
  const token = await createUserSession(userId)
  const response = await fetch(`http://127.0.0.1:3000/teams/${teamId}/cloud/summary`, {
    headers: { authorization: `Bearer ${token}` },
  })

  assert.equal(response.status, 200)
  const summary = summarySchema.parse(await response.json())

  assert.equal(summary.meters.find((b) => b.unit === 'computer_seconds')?.held, 600)
  const scope = { teamId: team, userId, viewerId: userId }
  const transfer = await createTransfer(scope, 'upload', [
    { fileName: 'sample.txt', contentType: 'text/plain', size: sample.length },
  ])
  const intent = transfer.files[0]

  assert(intent)
  const upload = new URL(intent.uploadUrl)

  assert.equal(upload.origin, config.fileTransfer.s3.publicEndpoint)
  const put = await fetch(`http://web:3000${upload.pathname}${upload.search}`, {
    method: 'PUT',
    body: sample,
    headers: { host: upload.host, 'content-type': 'text/plain' },
  })

  assert.equal(put.status, 200, 'Staging upload ingress failed')
  await finalizeTransfer(scope, transfer.groupId)
  const ready = await resolveDownloads(scope, transfer.groupId)
  const link = ready.files[0]?.downloadUrl

  assert(link)
  const download = new URL(link)

  assert.equal(download.origin, config.auth.publicBaseUrl)
  const get = await fetch(`http://web:3000${download.pathname}${download.search}`, {
    headers: { host: download.host, cookie: `ngertiin_session=${token}` },
  })

  assert.equal(get.status, 200, 'Staging download ingress failed')
  assert.equal(await get.text(), sample)
  console.log('Stored one synthetic grant, an unresolved create, its hold and a test object.')
}

async function verify() {
  assert(config.cloud.stopped, 'Restore with global stop enabled')
  for (const name of ['user_sessions', 'cli_tokens', 'cloud_downloads'])
    assert.equal(
      await db().collection(name).countDocuments(),
      0,
      'Stale access remained in the restore',
    )
  const { periods, buckets, allocations, events, journal, fleet } = cloudStore()
  const grant = await periods.findOne({ sourceId })

  assert(grant, 'Missing staging fixture')
  const before = await journal.countDocuments()

  await recoverCloud(true)
  await recoverCloud(true)
  assert.equal(await journal.countDocuments(), before)
  assert.equal(await periods.countDocuments({ sourceId }), 1)
  const balances = await buckets.find({ periodId: grant._id }).toArray()

  assert.equal(balances.length, 2)
  for (const balance of balances) assert((await verifyBalance(balance._id)).matches)
  assert.equal(balances.find((b) => b.unit === 'computer_seconds')?.held, 600)
  const allocation = await allocations.findOne({ periodId: grant._id, live: true })

  assert(allocation)
  assert.equal(
    await allocations.countDocuments({ live: true }),
    (await fleet.findOne({ _id: 'personal' }))?.claimed,
  )
  const event = await events.findOne({ target: allocation._id, kind: 'provision' })

  assert(event && event.state === 'pending')
  assert.equal(await claimCommand(event._id, 'replacement'), null)
  const group = await fileTransferGroups().findOne({
    userId: grant.userId,
    teamId: new ObjectId(grant.teamId),
    status: 'ready',
  })

  assert(group, 'Missing restored transfer group')
  const item = await fileTransferItems().findOne({ groupId: group._id, status: 'ready' })

  assert(item, 'Missing restored transfer item')
  checkStoredItem(group, item, store)
  const file = await store.openDownload(
    { key: item.objectKey, bucket: store.bucket, region: store.region },
    undefined,
    AbortSignal.timeout(10000),
  )

  assert.equal(await new Response(file.body).text(), sample)
  console.log(
    'Restored grant, ledger, hold, capacity, fenced command and object. No user sessions or replay.',
  )
}

// Operator endpoints remain unavailable. This local command has a fixed
// synthetic actor and can only change the dedicated staging database.
async function manual() {
  assert(config.cloud.enrollment && !config.cloud.stopped)
  const id = z.string().regex(/^[0-9a-f]{24}$/)
  const common = z
    .object({
      teamId: id,
      reason: z.string().min(1).max(80),
      key: z.string().min(1).max(128),
    })
    .strict()
  const input = z
    .discriminatedUnion('action', [
      common.extend({ action: z.literal('open'), contactId: id }),
      common.extend({
        action: z.literal('grant'),
        beneficiary: id,
        revision: z.number().int().positive(),
        start: z.string().datetime(),
        end: z.string().datetime(),
        sourceId: z.string(),
        credits: z.number().int().nonnegative(),
        seconds: z.number().int().nonnegative(),
      }),
    ])
    .parse(JSON.parse(await Bun.stdin.text()))
  const change = { teamId: input.teamId, actorId: 'staging', reason: input.reason, key: input.key }
  const receipt =
    input.action === 'open'
      ? await openAccount(change, input.contactId)
      : await grantPersonal(change, {
          ...input,
          start: new Date(input.start),
          end: new Date(input.end),
        })

  console.log(JSON.stringify(receipt))
}

await connectDb()
try {
  if (action !== 'inventory') await prepareCloudStorage()
  if (action === 'seed') await seed()
  else if (action === 'manual') await manual()
  else if (action === 'inventory') console.log(JSON.stringify(await billingInventory()))
  else if (action === 'verify') await verify()
  else throw new Error('Expected seed, inventory, manual or verify')
} finally {
  await closeDb()
}
