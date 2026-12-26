import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { app } from '@/index-app'
import { publishBoardChange } from '@/lib/agent/conversation-changes'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentProviderConnections, insertProviderConnection } from '@/lib/agent/providers/store'
import { checkQueuedPlacement } from '@/lib/agent/routine-placement'
import { summarySchema } from '@/lib/api/cloud'
import { closeDb, connectDb, db } from '@/lib/db'
import { AI_CONSENT_VERSION } from '@/lib/identity/ai-consent'
import { mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { removeUserFromTeam } from '@/lib/identity/team-removal'
import { transferTeamOwnership } from '@/lib/identity/team-roles'
import { signNgertiinToken } from '@/lib/identity/token'
import { assertCloudConfig } from '@/lib/instance/cloud'
import { assertSignupAllowed } from '@/lib/instance/policy'
import { claimComputer, requestDeletion, requestPause } from '@/lib/metering/allocations'
import { dispatchCall, reserveCall } from '@/lib/metering/calls'
import { freezePeriod, reverseDebit, reverseUnused } from '@/lib/metering/corrections'
import { closeHold, reserve, settleCall } from '@/lib/metering/holds'
import { available, CREDIT, flashTariff, expire } from '@/lib/metering/journal'
import { confirmDeleted, confirmPaused, confirmReady } from '@/lib/metering/observations'
import { claimCommand, unknownCommand } from '@/lib/metering/outbox'
import { confirmStopped, confirmUnstarted } from '@/lib/metering/outcomes'
import {
  checkLedger,
  recoverCloud,
  reconcileBalances,
  verifyBalance,
} from '@/lib/metering/recovery'
import { beginRun, renewRun } from '@/lib/metering/runs'
import { cancelRun } from '@/lib/metering/stop'
import { requireAuth, requireTeamMember } from '@/middleware/auth'
import { teamInvitations } from '@/models/team'
import routes from '@/routes/route-access.json'
import { runtimeStreamScope } from '@/routes/teams/runtime-stream-scope'

import { grantPersonal, openAccount } from './grants'
import { cloudStore } from './records'
import { billingInventory } from './shadow'
import { cloudTransaction, prepareCloudStorage } from './storage'

import type { Event } from './records'
import type { TeamAuthVariables } from '@/middleware/auth'

const enabled =
  config.cloud.fixtures &&
  /^ngertiin_cloud_test_[a-z0-9]+$/.test(config.mongoDb) &&
  /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(config.mongoUri)
const integration = test.skipIf(!enabled)
const id = () => new ObjectId().toHexString()
const a = id()
const b = id()
const admin = id()
const other = id()
const owner = id()
const peer = id()
const now = new Date()
const tokens = new Map<string, string>()

function sessionToken(uid: string) {
  const token = tokens.get(uid)

  if (!token) throw new Error('Missing fixture session')

  return token
}
const download = (uid: string, link: string) =>
  app.request(link, { headers: { cookie: `ngertiin_session=${sessionToken(uid)}` } })
const change = (teamId = a, actorId = 'fixture') => ({
  teamId,
  actorId,
  key: randomUUID(),
  reason: 'test',
})
const personal = (revision: number) => ({
  revision,
  beneficiary: owner,
  sourceId: randomUUID(),
  credits: 100,
  seconds: 3600,
  start: now,
  end: new Date(now.getTime() + 86_400_000),
})
const request = (user: string, path: string, body?: unknown, key = randomUUID() as string) =>
  app.request(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${tokens.get(user) ?? user}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
const path = (team: string, suffix = 'summary') => `/teams/${team}/cloud/${suffix}`

beforeAll(async () => {
  if (!enabled) return
  assertCloudConfig(config)
  await connectDb()
  if (await db().listCollections().hasNext()) throw new Error('Use a new random test database')
  await prepareCloudStorage()
  for (const uid of [admin, other, owner, peer]) {
    await users().insertOne({
      _id: new ObjectId(uid),
      email: `${uid}@example.invalid`,
      name: uid,
      username: uid,
      avatarURL: '',
      language: 'en',
      createdAt: now,
      updatedAt: now,
      aiConsent: { accepted: true, version: AI_CONSENT_VERSION, updatedAt: now },
    })
    tokens.set(uid, await createUserSession(uid))
  }
  for (const teamId of [a, b]) {
    const contact = teamId === a ? admin : other

    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: teamId,
      ownerID: new ObjectId(contact),
      avatarUrl: '',
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [contact, owner, ...(teamId === a ? [peer] : [])].map((userId) => ({
        userId: new ObjectId(userId),
        role: userId === contact ? 'ADMINISTRATOR' : 'EDITOR',
        joinedAt: now,
      })),
    })
  }
})

afterAll(async () => {
  if (enabled) await closeDb()
})

integration(
  'V1 / V3: authenticated summary is inert and legacy paid and operator routes are contained',
  async () => {
    const { accounts, journal, events, allocations } = cloudStore()
    const outgoing = spyOn(globalThis, 'fetch')
    const response = await request(owner, path(a))

    try {
      for (const operation of Object.keys(routes)) {
        const [method, route] = operation.split(' ')

        if (!route?.startsWith('/admin/')) continue
        const denied = await app.request(route.replace(/:[^/]+/g, a), {
          method,
          headers: { cookie: `ngertiin_session=${sessionToken(admin)}` },
        })

        expect(denied.status).toBe(404)
      }
      expect((await request(admin, `/teams/${a}/box-billing/subscription`)).status).toBe(404)
      expect(outgoing).not.toHaveBeenCalled()
    } finally {
      outgoing.mockRestore()
    }

    expect(response.status).toBe(200)
    expect(await agentConversations().countDocuments()).toBe(0)
    expect(response.headers.get('cache-control')).toContain('no-store')
    const first = summarySchema.parse(await response.json())

    expect(Object.values(first.actions).some(Boolean)).toBe(false)
    expect(first.meters).toEqual([])
    expect((await request(peer, path(b))).status).toBe(403)
    expect((await request(signNgertiinToken(owner, 60), path(a))).status).toBe(403)
    expect((await request(admin, '/admin/session')).status).toBe(404)
    expect((await request(admin, `/teams/${a}/box-billing/page`, { vcpus: 2 })).status).toBe(404)
    for (const c of [accounts, journal, events, allocations])
      expect(await c.countDocuments()).toBe(0)
  },
)

integration(
  'V2 / V9: a nomination is not a grant and an overlapping member has independent accounts',
  async () => {
    const { revision } = await openAccount(change(), admin)
    const requests = path(a, 'access-requests')

    expect(
      summarySchema.parse(await (await request(owner, path(a))).json()).actions.requestAccess,
    ).toBe(true)
    const key = randomUUID()
    const nominate = () => request(owner, requests, { revision }, key)
    const [one, two] = await Promise.all([nominate(), nominate()])

    expect(one.status).toBe(200)
    const nomination = (await one.json()) as { id: string }

    expect(await two.json()).toEqual(nomination)
    const pending = summarySchema.parse(await (await request(owner, path(a))).json())

    expect(pending.accessRequested).toBe(true)
    expect(pending.actions.requestAccess).toBe(false)
    expect((await request(owner, requests, { revision: 999 }, key)).status).toBe(409)
    expect((await request(peer, requests)).status).toBe(403)
    const decision = `${requests}/${nomination.id}/decision`

    expect((await request(admin, decision, { revision, accept: true })).status).toBe(200)
    expect(summarySchema.parse(await (await request(owner, path(a))).json()).seat).toBe('unfunded')
    const grant = personal(2)
    const operator = change()
    const results = await Promise.all([
      grantPersonal(operator, grant),
      grantPersonal(operator, grant),
    ])

    expect(results[0]).toEqual(results[1])
    expect(await cloudStore().journal.countDocuments()).toBe(2)
    expect(summarySchema.parse(await (await request(owner, path(a))).json()).seat).toBe('active')
    for (const [user, team] of [
      [owner, b],
      [peer, a],
      [admin, a],
    ] as const) {
      const summary = summarySchema.parse(await (await request(user, path(team))).json())

      expect(summary.meters).toEqual([])
      expect(summary.payer).toBeNull()
    }
    await expect(grantPersonal(change(), { ...personal(3), beneficiary: peer })).rejects.toThrow()
    await expect(grantPersonal(change(), personal(3))).rejects.toThrow()
  },
)

const member = { teamId: a, userId: owner }

integration(
  'V15: concurrent holds serialize and a correction is immutable and idempotent',
  async () => {
    const { periods, buckets, journal } = cloudStore()
    const period = (await periods.findOne(member))!
    const balance = async () => (await buckets.findOne({ ...member, unit: 'ai_nano_usd' }))!
    const attempt = (amount: number) =>
      cloudTransaction((tx) =>
        reserve(tx, period, {
          operationId: randomUUID(),
          amount: amount * CREDIT,
          unit: 'ai_nano_usd',
          generation: 1,
          fence: 1,
          deadline: period.end,
        }),
      )
    const results = await Promise.allSettled([attempt(70), attempt(50)])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const winner = results.find((r) => r.status === 'fulfilled')!.value

    expect(available(await balance())).toBe(100 * CREDIT - winner.amount)
    const receipt = { reference: randomUUID(), actual: 42 * CREDIT, at: new Date() }

    await cloudTransaction((tx) => closeHold(tx, winner, { kind: 'settled', receipt }))
    const claim = { ...member, generation: 1, fence: 1, holdId: winner._id }

    expect(await settleCall(claim, receipt)).toBe(42 * CREDIT)
    expect(available(await balance())).toBe(58 * CREDIT)
    const debit = (await journal.findOne({ kind: 'debit', operationId: winner.operationId }))!
    const correction = change()

    await reverseDebit(correction, debit._id, 10 * CREDIT)
    await reverseDebit(correction, debit._id, 10 * CREDIT)
    expect(available(await balance())).toBe(68 * CREDIT)
    await expect(reverseDebit(change(), debit._id, 33 * CREDIT)).rejects.toThrow()
    expect((await verifyBalance(debit.bucketId)).matches).toBe(true)
    const usage = path(a, `usage?periodId=${period._id}`)

    expect((await request(owner, usage)).status).toBe(200)
    expect(await (await request(peer, usage)).json()).toEqual({ entries: [], next: null })
  },
)

async function command(target: string, kind: Event['kind']) {
  const event = await cloudStore().events.findOne({
    target,
    state: 'queued',
    kind,
  })

  expect(event).not.toBeNull()
  const [first, second] = await Promise.all([
    claimCommand(event!._id, 'one'),
    claimCommand(event!._id, 'two'),
  ])

  expect([first, second].filter(Boolean)).toHaveLength(1)

  return (first ?? second)!
}

const setup = { revision: 3, seconds: 300, modelPayer: 'cloud' as const }
const start = () => claimComputer(change(a, owner), setup)
const proof = { workspace: 'fixture', machineId: randomUUID(), diskId: randomUUID() }
const observation = () => ({ ...proof, reference: randomUUID(), observedAt: new Date() })

integration(
  'V4: one allocation, private placement, call replay, consent and uncertain cancellation',
  async () => {
    const { allocations, holds } = cloudStore()
    const requests = await Promise.allSettled([start(), start()])

    expect(requests.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const machine = (await allocations.findOne({ ...member, live: true }))!
    const create = await command(machine._id, 'provision')
    const startedAt = new Date()

    expect(
      await confirmReady(create, {
        ...observation(),
        deviceId: machine.deviceId,
        startedAt,
        hardStop: machine.hardStop,
      }),
    ).toBe(true)
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      ...member,
      sessionId,
      title: 'Synthetic',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      generalAccess: 'none',
      participantIds: [peer],
      runtimeId: machine.deviceId,
      providerConnectionId: 'cloud-fixture:flash-v1',
    })
    const opts = {
      sessionId,
      revision: 3,
      allocationId: machine._id,
      generation: machine.generation,
      worker: 'first',
    }

    await expect(beginRun(change(a, owner), opts)).rejects.toThrow()
    await agentConversations().updateOne({ sessionId }, { $set: { participantIds: [] } })
    const run = await beginRun(change(a, owner), opts)
    const lease = {
      ...member,
      runId: run.id,
      generation: machine.generation,
      fence: run.revision,
      worker: opts.worker,
    }

    await expect(beginRun(change(a, owner), opts)).rejects.toThrow()
    await expect(renewRun({ ...lease, worker: 'second' })).rejects.toThrow()
    await expect(renewRun({ ...lease, teamId: b })).rejects.toThrow()
    const call = await reserveCall(lease, 'one', 'fingerprint', {
      inputLimit: 128000,
      outputLimit: 16000,
    })

    expect(call.amount).toBe(57600000)
    expect(
      (await reserveCall(lease, 'one', 'fingerprint', { inputLimit: 128000, outputLimit: 16000 }))
        ._id,
    ).toBe(call._id)
    await expect(
      reserveCall(lease, 'one', 'changed', { inputLimit: 128000, outputLimit: 16000 }),
    ).rejects.toThrow()
    const claim = { ...lease, holdId: call._id }

    await users().updateOne({ _id: new ObjectId(owner) }, { $set: { 'aiConsent.accepted': false } })
    await expect(dispatchCall(claim)).rejects.toThrow()
    await users().updateOne({ _id: new ObjectId(owner) }, { $set: { 'aiConsent.accepted': true } })
    expect(
      await Promise.all([dispatchCall(claim), dispatchCall(claim)]).then((r) => r.filter(Boolean)),
    ).toHaveLength(1)
    expect(await cancelRun(member, run.id)).toBe('stop_requested')
    expect(await settleCall(claim)).toBeNull()
    expect((await holds.findOne({ _id: call._id }))?.state).toBe('pending')
    const actual = flashTariff(1, 15, 20)
    const usage = { reference: randomUUID(), actual, at: new Date(), supplierNanoUsd: 19600 }

    await expect(
      settleCall({ ...claim, generation: claim.generation + 1 }, usage),
    ).rejects.toThrow()
    const stop = await command(run.id, 'stop')

    await unknownCommand(stop)
    await expect(
      confirmStopped(stop, {
        ...observation(),
        runId: run.id,
        fence: run.revision + 1,
      }),
    ).rejects.toThrow()
    await confirmStopped(stop, { ...observation(), runId: run.id, fence: run.revision })
    expect((await holds.findOne({ _id: call._id }))?.state).toBe('pending')
    expect((await allocations.findOne({ _id: machine._id }))?.state).toBe('ready')
    expect(await settleCall(claim, usage)).toBe(actual)
    const next = await beginRun(change(a, owner), opts)
    const second = { ...lease, runId: next.id, fence: next.revision }
    const full = await reserveCall(second, 'turn-one', 'first', {
      inputLimit: 128000,
      outputLimit: 16000,
    })

    expect(await dispatchCall({ ...second, holdId: full._id })).toBe(true)
    await settleCall(
      { ...second, holdId: full._id },
      { ...observation(), at: new Date(), actual: full.amount },
    )
    const tool = await reserveCall(second, 'tool-followup', 'second', {
      inputLimit: 128000,
      outputLimit: 16000,
      minimumOutput: 100,
    })

    expect(tool.outputLimit).toBe(3333)
    expect(tool.amount + full.amount).toBeLessThanOrEqual(10 * CREDIT)
    await agentConversations().updateOne({ sessionId }, { $inc: { chiefRevision: 1 } })
    await expect(dispatchCall({ ...second, holdId: tool._id })).rejects.toThrow()
    await requestPause(member, machine._id, machine.generation)
    const pause = await command(machine._id, 'pause')

    await unknownCommand(pause)
    expect(await claimCommand(pause.id, 'other')).toBeNull()
    await confirmPaused(pause, observation())
    expect((await holds.findOne({ _id: tool._id }))?.state).toBe('released')
    expect((await cloudStore().runs.findOne({ _id: next.id }))?.state).toBe('interrupted')
    await expect(renewRun(lease)).rejects.toThrow()
    expect(await reconcileBalances()).toEqual([])
  },
)

integration(
  'V14: restart fences the sender, retains the machine and requires a deletion receipt',
  async () => {
    const { allocations, fleet, events } = cloudStore()
    const machine = (await allocations.findOne({ ...member, live: true }))!
    const resume = { allocationId: machine._id, generation: machine.generation }

    await claimComputer(change(a, owner), { ...setup, resume })
    const wake = await command(machine._id, 'resume')

    await recoverCloud(true)
    expect(await claimCommand(wake.id, 'other')).toBeNull()
    await expect(start()).rejects.toThrow()
    const updated = (await allocations.findOne({ ...member, live: true }))!

    expect(updated.generation).toBe(machine.generation + 1)
    const startedAt = new Date()

    expect(
      await confirmReady(wake, {
        ...observation(),
        deviceId: updated.deviceId,
        startedAt,
        hardStop: updated.hardStop,
      }),
    ).toBe(false)
    await confirmPaused(await command(machine._id, 'pause'), observation())
    await requestDeletion(change(), owner, machine._id, updated.generation, now)
    const deletion = await command(machine._id, 'delete')

    await unknownCommand(deletion)
    await recoverCloud(true)
    await expect(
      confirmDeleted(deletion, { ...observation(), snapshotsDeleted: false }),
    ).rejects.toThrow()
    expect((await fleet.findOne({ _id: 'personal' }))?.claimed).toBe(1)
    await expect(start()).rejects.toThrow()
    await confirmDeleted(deletion, { ...observation(), snapshotsDeleted: true })
    expect((await fleet.findOne({ _id: 'personal' }))?.claimed).toBe(0)
    expect(await allocations.countDocuments({ live: true })).toBe(0)
    expect((await events.findOne({ _id: deletion.id }))?.state).toBe('done')
    expect(await reconcileBalances()).toEqual([])
  },
)

integration('V15: held amounts expire in place without consuming a new grant', async () => {
  await openAccount(change(b), other)
  const grant = await grantPersonal(change(b), personal(1))
  const { periods, buckets, journal } = cloudStore()
  const period = (await periods.findOne({ _id: grant.id }))!
  const hold = await cloudTransaction((tx) =>
    reserve(tx, period, {
      operationId: randomUUID(),
      amount: 70 * CREDIT,
      unit: 'ai_nano_usd',
      generation: 1,
      fence: 1,
      deadline: period.end,
    }),
  )

  await cloudTransaction(async (tx) => {
    const atCutoff = { ...tx, now: period.end }
    const bucket = (await buckets.findOne({ _id: hold.bucketId }, { session: tx.session }))!

    await expire(atCutoff, bucket)
    expect(bucket.expired).toBe(30 * CREDIT)
    await closeHold(atCutoff, hold, {
      kind: 'settled',
      receipt: {
        reference: randomUUID(),
        at: period.end,
        actual: 42 * CREDIT,
      },
    })
  })
  const expired = (await buckets.findOne({ _id: hold.bucketId }))!

  expect((await journal.findOne({ bucketId: hold.bucketId, kind: 'release' }))?.amount).toBe(
    28 * CREDIT,
  )
  expect(expired.expired).toBe(58 * CREDIT)
  expect(available(expired)).toBe(0)
  expect(await journal.countDocuments({ bucketId: hold.bucketId, kind: 'expire' })).toBe(2)
  const next = await grantPersonal(change(b), {
    ...personal(2),
    start: period.end,
    end: new Date(period.end.getTime() + 86400000),
  })

  expect(available((await buckets.findOne({ periodId: next.id, unit: 'ai_nano_usd' }))!)).toBe(
    100 * CREDIT,
  )
  expect(await transferTeamOwnership(b, owner, other)).toBe('transferred')
  expect((await cloudStore().accounts.findOne({ _id: b }))?.contactId).toBe(other)
  expect((await request(owner, path(b, 'access-requests'))).status).toBe(404)
})

integration(
  'V4 / V15: an unknown receipt after the deadline is a recorded loss and a dispute can only reverse unused value once',
  async () => {
    const { periods, holds, journal } = cloudStore()
    const period = (await periods.findOne(member))!
    const hold = await cloudTransaction((tx) =>
      reserve(tx, period, {
        operationId: randomUUID(),
        amount: CREDIT,
        unit: 'ai_nano_usd',
        generation: 3,
        fence: 3,
        deadline: period.end,
      }),
    )

    await holds.updateOne({ _id: hold._id }, { $set: { state: 'dispatching' } })
    const claim = { ...member, holdId: hold._id, generation: 3, fence: 3 }

    await settleCall(claim)
    await freezePeriod(change(), period._id, 3, 'dispute')
    await expect(start()).rejects.toThrow()
    const refund = randomUUID()
    const attempt = change()

    await expect(reverseUnused(attempt, period._id, refund)).rejects.toThrow()
    await holds.updateOne({ _id: hold._id }, { $set: { pendingUntil: new Date() } })
    await recoverCloud()
    expect(await settleCall(claim, { reference: randomUUID(), actual: 100, at: new Date() })).toBe(
      0,
    )
    expect(await journal.countDocuments({ operationId: hold.operationId, kind: 'loss' })).toBe(1)
    const receipt = await reverseUnused(attempt, period._id, refund)

    expect(await reverseUnused(attempt, period._id, refund)).toEqual(receipt)
    await expect(reverseUnused(change(), period._id, randomUUID())).rejects.toThrow()
    expect(await reconcileBalances()).toEqual([])
  },
)

integration(
  'V2: removal closes the active stream, invalidates cached links, queued actors and stale membership',
  async () => {
    const route = `/teams/${a}/file-transfers`
    const store = config.fileTransfer.s3
    const file = 'private cloud sample'
    let url: string | undefined

    if (store.endpoint?.startsWith('http://127.0.0.1:') && store.bucket === 'cloud-test') {
      const upload = await request(owner, route, {
        direction: 'upload',
        files: [{ fileName: 'test.txt', size: file.length }],
      })

      expect(upload.status).toBe(201)
      const result = (await upload.json()) as { groupId: string; files: { uploadUrl: string }[] }

      expect((await fetch(result.files[0]!.uploadUrl, { method: 'PUT', body: file })).ok).toBe(true)
      const groupPath = `${route}/${result.groupId}`

      expect((await request(owner, `${groupPath}/finalize`, {})).ok).toBe(true)
      expect((await request(peer, groupPath)).status).toBe(404)
      expect((await request(owner, groupPath.replace(a, b))).status).toBe(404)
      const ready = (await (await request(owner, `${groupPath}/download`)).json()) as {
        files: { downloadUrl: string }[]
      }

      url = ready.files[0]!.downloadUrl
      expect(new URL(url).pathname).toBe('/_workspace/cloud-download')
      expect((await app.request(url)).status).toBe(401)
      expect(await (await download(owner, url)).text()).toBe(file)
      expect((await download(peer, url)).status).toBe(404)
    }
    const stream = await request(owner, `/teams/${a}/agent-changes`)

    expect(stream.status).toBe(200)
    const reader = stream.body!.getReader()

    expect((await reader.read()).done).toBe(false)
    const task = (await agentConversations().findOne(member))!
    const queued = { actorUserId: owner, receivedAt: new Date().toISOString() }

    await checkQueuedPlacement(queued, task)
    expect(await removeUserFromTeam(a, owner, admin)).toBe('removed')
    publishBoardChange({ teamId: a, boardChanged: true, boardId: 'after-removal' })
    expect((await reader.read()).done).toBe(true)
    if (url) expect((await download(owner, url)).status).toBe(404)
    await expect(checkQueuedPlacement(queued, task)).rejects.toThrow()
    expect((await request(owner, path(a))).status).toBe(403)
    expect((await request(owner, path(b))).status).toBe(200)
    await teams().updateOne(
      { _id: new ObjectId(a) },
      {
        $push: {
          members: {
            userId: new ObjectId(owner),
            role: 'EDITOR',
            joinedAt: new Date(),
          },
        },
      },
    )
    await expect(checkQueuedPlacement(queued, task)).rejects.toThrow()
    if (url) expect((await download(owner, url)).status).toBe(404)
    expect(summarySchema.parse(await (await request(owner, path(a))).json()).seat).toBe(
      'unassigned',
    )
    expect((await cloudStore().accounts.findOne({ _id: a }))?.suspended).toBe(true)
  },
)

async function freshTeam() {
  const team = new ObjectId()
  const teamId = team.toHexString()
  const _id = new ObjectId(admin)

  await teams().insertOne({
    _id: team,
    name: 'Isolated team',
    avatarUrl: '',
    ownerID: _id,
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: [
      { userId: _id, role: 'ADMINISTRATOR', joinedAt: now },
      { userId: new ObjectId(owner), role: 'EDITOR', joinedAt: now },
    ],
  })

  return teamId
}

integration(
  'V2 / V9: funding stays independent and a revoked credential blocks dispatch',
  async () => {
    const time = await freshTeam()
    const ai = await freshTeam()
    const initial = { ...setup, revision: 2 }

    for (const teamId of [time, ai]) {
      await openAccount(change(teamId), admin)
      await grantPersonal(change(teamId), {
        ...personal(1),
        credits: teamId === time ? 0 : 100,
        seconds: teamId === time ? 600 : 0,
      })
      const summary = summarySchema.parse(await (await request(owner, path(teamId))).json())

      expect(summary.capabilities.computerFunded).toBe(teamId === time)
      expect(summary.capabilities.aiFunded).toBe(teamId === ai)
      await expect(claimComputer(change(teamId, owner), initial)).rejects.toThrow(
        teamId === time ? 'No remaining AI' : 'No remaining Computer',
      )
      expect(await cloudStore().allocations.countDocuments({ teamId })).toBe(0)
    }
    const customer = await insertProviderConnection({
      teamId: time,
      ownerId: owner,
      label: 'Fixture',
      scope: 'personal',
      provider: 'openai-api',
      billingMode: 'api_key',
      backing: 'control_plane_proxy',
      status: 'ready',
      encryptedSecret: {
        v: 1,
        alg: 'A256GCM',
        keyId: 'fixture',
        iv: '',
        authTag: '',
        ciphertext: 'synthetic',
      },
    })
    const options = {
      ...initial,
      modelPayer: 'customer' as const,
      connectionId: customer.connectionId,
    }

    await expect(claimComputer(change(ai, owner), options)).rejects.toThrow()
    const result = await claimComputer(change(time, owner), options)
    const { events, buckets, allocations } = cloudStore()
    const event = (await events.findOne({ target: result.id, kind: 'provision' }))!

    await agentProviderConnections().updateOne(
      { connectionId: customer.connectionId },
      { $set: { status: 'revoked' } },
    )
    await expect(claimCommand(event._id, 'worker')).rejects.toThrow()
    await recoverCloud()
    expect((await events.findOne({ _id: event._id }))?.attempt).toBe(0)
    expect((await buckets.findOne({ teamId: time, unit: 'computer_seconds' }))?.held).toBe(0)
    expect(await allocations.countDocuments({ teamId: time, live: true })).toBe(0)
  },
)

integration(
  'V14: an unknown create occupies capacity until an authoritative no-execution receipt',
  async () => {
    const teamId = await freshTeam()

    await openAccount(change(teamId), admin)
    await grantPersonal(change(teamId), { ...personal(1), end: new Date(Date.now() + 120_000) })
    const create = await claimComputer(change(teamId, owner), { ...setup, revision: 2 })
    const claim = await command(create.id, 'provision')
    const { events, allocations, buckets } = cloudStore()
    const balance = () => buckets.findOne({ teamId, unit: 'computer_seconds' })

    expect((await balance())!.held).toBeLessThanOrEqual(120)
    await unknownCommand(claim)
    await unknownCommand(claim)
    await recoverCloud(true)
    expect((await balance())!.held).toBeGreaterThan(0)
    expect(await allocations.countDocuments({ live: true, teamId })).toBe(1)
    expect(await events.countDocuments({ target: claim.id, kind: 'incident' })).toBe(1)
    const receipt = {
      ...observation(),
      supplierKey: claim.supplierKey,
      outcome: 'not_created' as const,
    }

    await expect(confirmUnstarted(claim, { ...receipt, supplierKey: 'wrong' })).rejects.toThrow()
    await confirmUnstarted(claim, receipt)
    expect((await balance())!.held).toBe(0)
    expect((await balance())!.debited).toBe(0)
    expect(await allocations.countDocuments({ live: true, teamId })).toBe(0)
    await checkLedger()
  },
)

integration(
  'V2: revocation closes a live runtime socket and does not affect a second team',
  async () => {
    const teamId = await freshTeam()
    const route = new Hono<{ Variables: TeamAuthVariables }>()

    route.get(
      '/:teamId',
      requireAuth,
      requireTeamMember(),
      upgradeWebSocket((c) =>
        runtimeStreamScope(c, {
          onOpen: (_, socket) => socket.send('ready'),
        }),
      ),
    )
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      websocket,
      fetch: (req, listener) => route.fetch(req, { server: listener }),
    })
    const socket = new WebSocket(`ws://127.0.0.1:${server.url.port}/${teamId}`, {
      headers: { authorization: `Bearer ${sessionToken(owner)}` },
    })

    try {
      const closed = new Promise<number>((resolve) => {
        socket.onclose = (e) => resolve(e.code)
      })
      const ready = new Promise((resolve) => {
        socket.onmessage = (event) => resolve(event.data)
      })

      expect(await Promise.race([ready, closed])).toBe('ready')
      expect(await removeUserFromTeam(teamId, owner, admin)).toBe('removed')
      expect(await closed).toBe(1008)
      expect((await request(owner, path(b))).status).toBe(200)
    } finally {
      socket.close()
      await server.stop(true)
    }
  },
)

integration(
  'V1 / V3: lost billing contact authority and legacy money cannot fund a seat',
  async () => {
    const legacy = await freshTeam()
    const teamId = await freshTeam()

    await teams().updateOne({ _id: new ObjectId(legacy) }, { $set: { boxVcpuLimit: 2 } })
    await expect(openAccount(change(legacy), admin)).rejects.toThrow('Review billing ownership')
    await openAccount(change(teamId), admin)
    const access = path(teamId, 'access-requests')

    const inventory = await billingInventory()

    expect(inventory.legacyTeams).toBe(1)
    expect(inventory.conflictingAuthorities).toBe(0)
    expect((await request(admin, access)).status).toBe(200)
    await transferTeamOwnership(teamId, owner, admin)
    await removeUserFromTeam(teamId, admin, owner)
    await teams().updateOne(
      { _id: new ObjectId(teamId) },
      {
        $push: {
          members: {
            userId: new ObjectId(admin),
            joinedAt: new Date(),
            role: 'ADMINISTRATOR',
          },
        },
      },
    )

    expect((await request(admin, access)).status).toBe(404)
    expect((await request(owner, access)).status).toBe(404)
    expect(
      summarySchema.parse(await (await request(owner, path(teamId))).json()).actions.requestAccess,
    ).toBe(false)
    expect((await request(owner, access, { revision: 1 })).status).toBe(404)
  },
)

integration(
  'V4: global stop cancels a queued create and keeps history and settlement available',
  async () => {
    const teamId = await freshTeam()

    await openAccount(change(teamId), admin)
    const grant = await grantPersonal(change(teamId), personal(1))
    const allocation = await claimComputer(change(teamId, owner), { ...setup, revision: 2 })
    const { events, holds } = cloudStore()
    const queued = (await events.findOne({ target: allocation.id, kind: 'provision' }))!

    config.cloud.stopped = true
    try {
      await expect(claimCommand(queued._id, 'test')).rejects.toThrow('suspended')
      expect(summarySchema.parse(await (await request(owner, path(teamId))).json()).seat).toBe(
        'suspended',
      )
      expect((await request(owner, path(teamId, `usage?periodId=${grant.id}`))).status).toBe(200)
      await recoverCloud()
      expect((await holds.findOne({ teamId }))?.state).toBe('released')
      expect((await events.findOne({ _id: queued._id }))?.attempt).toBe(0)
      await checkLedger()
    } finally {
      config.cloud.stopped = false
    }
  },
)

integration('V1: login-only invitation honors exact mailbox, window and stop', async () => {
  const prior = { ...config.cloud }
  const email = 'person+pilot@example.invalid'

  try {
    config.cloud.loginInvite = (candidate) => candidate === email
    config.cloud.budget = {
      start: new Date(Date.now() - 60000).toISOString(),
      end: new Date(Date.now() + 60000).toISOString(),
      aiCents: 100, computerCents: 3000, aiReserveCents: 1, computerReserveCents: 1,
    }
    await assertSignupAllowed(email)
    await expect(assertSignupAllowed('person@example.invalid')).rejects.toThrow()
    config.cloud.stopped = true
    await expect(assertSignupAllowed(email)).rejects.toThrow()
    config.cloud.stopped = false
    config.cloud.budget.end = new Date().toISOString()
    await expect(assertSignupAllowed(email)).rejects.toThrow()
  } finally {
    Object.assign(config.cloud, prior)
  }
})

integration(
  'V1 / V2: invitation, CLI and workspace proxy enforce the same account boundary',
  async () => {
    const teamId = await freshTeam()
    const email = 'invited@example.invalid'
    const invite = new ObjectId()

    await expect(assertSignupAllowed(email)).rejects.toThrow()
    await teamInvitations().insertOne({
      _id: invite,
      teamId: new ObjectId(teamId),
      inviterId: new ObjectId(admin),
      invitedAt: new Date(),
      inviteeEmail: email,
    })
    await assertSignupAllowed(email)
    config.cloud.enrollment = false
    try {
      await expect(assertSignupAllowed(email)).rejects.toThrow()
    } finally {
      config.cloud.enrollment = true
    }
    await teamInvitations().updateOne({ _id: invite }, { $set: { rejectedAt: new Date() } })
    await expect(assertSignupAllowed(email)).rejects.toThrow()
    const cli = await mintCliToken({ kind: 'personal', userId: owner, name: 'Test' })
    const agent = await mintCliToken({ kind: 'agent', userId: owner, teamId, name: 'Test' })
    const { revision } = await openAccount(change(teamId), admin)
    const access = path(teamId, 'access-requests')

    expect((await request(cli.token, path(teamId))).status).toBe(200)
    expect((await request(agent.token, path(teamId))).status).toBe(403)
    expect((await request(cli.token, access, { revision })).status).toBe(403)
    const key = randomUUID()
    const submit = (value: number) =>
      app.request(`/_workspace${access}`, {
        method: 'POST',
        headers: {
          'x-ngertiin-client': 'workspace',
          cookie: `ngertiin_session=${sessionToken(owner)}`,
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify({ revision: value }),
      })
    const submitted = await submit(revision)

    expect(submitted.status).toBe(200)
    expect(await (await submit(revision)).json()).toEqual(await submitted.json())
    expect((await submit(revision + 1)).status).toBe(409)
    expect(
      await cloudStore().audit.countDocuments({ teamId, actorId: owner, action: 'request' }),
    ).toBe(1)
  },
)

integration(
  'V4 / V14: losing a streaming worker fences its lease and preserves pending costs',
  async () => {
    const teamId = await freshTeam()
    const userId = owner
    const { runs, holds, allocations, events } = cloudStore()

    await openAccount(change(teamId), admin)
    const grant = await grantPersonal(change(teamId), personal(1))
    const create = await claimComputer(change(teamId, userId), {
      ...setup,
      revision: grant.revision,
    })
    const machine = (await allocations.findOne({ _id: create.id }))!
    const deviceId = machine.deviceId
    const identity = { machineId: randomUUID(), diskId: randomUUID() }
    const startedAt = new Date()

    expect(
      await confirmReady(await command(machine._id, 'provision'), {
        ...observation(),
        ...identity,
        startedAt,
        hardStop: machine.hardStop,
        deviceId,
      }),
    ).toBe(true)
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      teamId,
      userId,
      sessionId,
      title: 'Synthetic',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      generalAccess: 'none',
      runtimeId: deviceId,
      providerConnectionId: 'cloud-fixture:flash-v1',
    })
    const worker = 'streaming-worker'
    const run = await beginRun(change(teamId, userId), {
      sessionId,
      allocationId: machine._id,
      generation: machine.generation,
      worker,
      revision: grant.revision,
    })
    const lease = {
      teamId,
      userId,
      runId: run.id,
      fence: run.revision,
      generation: machine.generation,
      worker,
    }
    const call = await reserveCall(lease, 'streaming', 'first', {
      inputLimit: 200,
      outputLimit: 500,
    })

    expect(await dispatchCall({ ...lease, holdId: call._id })).toBe(true)
    await recoverCloud(true)
    await recoverCloud(true)
    expect((await runs.findOne({ _id: run.id }))?.state).toBe('stop_requested')
    expect((await holds.findOne({ _id: call._id }))?.state).toBe('pending')
    await expect(renewRun(lease)).rejects.toThrow()
    await expect(dispatchCall({ ...lease, holdId: call._id })).rejects.toThrow()
    expect(await events.countDocuments({ target: run.id, kind: 'stop' })).toBe(1)
    const stop = await command(run.id, 'stop')

    await recoverCloud(true)
    expect(await claimCommand(stop.id, 'other')).toBeNull()
    await confirmPaused(await command(create.id, 'pause'), { ...observation(), ...identity })
    expect((await runs.findOne({ _id: run.id }))?.state).toBe('interrupted')
    expect((await events.findOne({ _id: stop.id }))?.state).toBe('done')
    const usage = { reference: randomUUID(), actual: call.amount + 50, at: new Date() }

    expect(await settleCall({ ...lease, holdId: call._id }, usage)).toBe(call.amount)
    expect(
      (await cloudStore().journal.findOne({ operationId: call.operationId, kind: 'loss' }))?.amount,
    ).toBe(50)
    await checkLedger()
  },
)

integration('V15: an overdue call loses its charge even when the sweeper has not run', async () => {
  const teamId = await freshTeam()

  await openAccount(change(teamId), admin)
  const grant = await grantPersonal(change(teamId), personal(1))
  const { periods, holds, journal } = cloudStore()
  const period = (await periods.findOne({ _id: grant.id }))!
  const hold = await cloudTransaction((tx) =>
    reserve(tx, period, {
      operationId: randomUUID(),
      amount: CREDIT,
      unit: 'ai_nano_usd',
      generation: 1,
      fence: 1,
      deadline: period.end,
    }),
  )

  await holds.updateOne(
    { _id: hold._id },
    {
      $set: {
        state: 'dispatching',
        deadline: new Date(Date.now() - 86_400_001),
      },
    },
  )
  const claim = { teamId, userId: owner, generation: 1, fence: 1, holdId: hold._id }
  const lateReceipt = { reference: randomUUID(), actual: 1000, at: new Date() }

  expect(await settleCall(claim, lateReceipt)).toBe(0)
  expect(await settleCall(claim, lateReceipt)).toBe(0)
  expect(await journal.countDocuments({ operationId: hold.operationId, kind: 'debit' })).toBe(0)
  expect((await journal.findOne({ operationId: hold.operationId, kind: 'loss' }))?.amount).toBe(
    1000,
  )
  await checkLedger()
})
