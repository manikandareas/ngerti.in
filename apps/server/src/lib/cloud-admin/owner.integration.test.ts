import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, expect, setSystemTime, test } from 'bun:test'

import { config } from '@/config'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { closeDb, db } from '@/lib/db'
import { issueEmailOtpCode, verifyEmailOtp } from '@/lib/email-otp'
import { cloudSummary, cloudUsage } from '@/lib/entitlements/summary'
import { base32Decode, totpCode } from '@/lib/identity/mfa-codes'
import { addUserToTeam, createTeamForUser } from '@/lib/identity/team-enrollment'
import { getMyTeams, getTeamMembership } from '@/lib/identity/teams'
import { assertSignupAllowed } from '@/lib/instance/policy'
import { claimComputer, requestPause } from '@/lib/metering/allocations'
import { reserveCall, dispatchCall } from '@/lib/metering/calls'
import { closeHold, reserve, settleCall } from '@/lib/metering/holds'
import { CREDIT } from '@/lib/metering/journal'
import { claimCommand } from '@/lib/metering/outbox'
import { recoverCloud, verifyBalance } from '@/lib/metering/recovery'
import { finishRun } from '@/lib/metering/runs'
import { recordVisit } from '@/lib/waitlist'
import { visitors, waitlist } from '@/lib/waitlist-store'

import { firstOwnerEmail } from './bootstrap'
import {
  computer,
  customer,
  enabled,
  fund,
  grant,
  id,
  input,
  privateContent,
  startFixture,
} from './fixture.test-support'
import { provisionOwner } from './identity'
import { openIncident } from './incidents'
import { ownerApi } from './router'
import { guardCloudRoutine } from './routine'
import { privateConfig } from './settings'
import { adminStore } from './store'

import type { ActionInput, Command, Dashboard, Query } from './contract'

const integration = test.skipIf(!enabled)
const password = randomUUID()
let secret: string
let codes: string[]
let owner: string
let cookie = ''
let loginCode = ''

function useCredentials(next: { secret: string; codes: string[] }) {
  secret = next.secret
  codes = next.codes
}
const step = (factor = secret) => {
  setSystemTime(new Date(Date.now() + 31_000))

  return totpCode(base32Decode(factor), Math.floor(Date.now() / 30_000))
}

function api(
  path: string,
  data: unknown = {},
  session = cookie,
  key: string = randomUUID(),
  headers: Record<string, string> = {},
) {
  const { origin, host } = privateConfig()

  return ownerApi.request(`${origin}/api/${path}`, {
    method: 'POST',
    headers: {
      host,
      origin,
      cookie: session,
      'content-type': 'application/json',
      'idempotency-key': key,
      ...headers,
    },
    body: JSON.stringify(data),
  })
}
async function login(stopOnly: boolean) {
  const code = step()
  const response = await api('login', { password, code, stopOnly }, '')

  expect(response.status).toBe(200)
  const header = response.headers.get('set-cookie')!

  expect(header).toContain('HttpOnly')
  expect(header).toContain('SameSite=Strict')

  return { cookie: header.split(';')[0]!, code }
}
async function signIn() {
  const session = await login(false)

  cookie = session.cookie
  loginCode = session.code
}

async function read(query: Query = {}): Promise<Dashboard> {
  const r = await api('dashboard', query)

  expect(r.status).toBe(200)
  const body = await r.text()

  for (const forbidden of [
    secret,
    password,
    privateContent,
    '@example.invalid',
    cookie.split('=')[1]!,
    codes[0]!,
  ])
    expect(body).not.toContain(forbidden)

  return JSON.parse(body) as Dashboard
}
function action(command: Command, revision = 0, code: string | undefined = step()): ActionInput {
  return { command, revision, code, caseRef: 'OPS-1001', reason: 'investigation' }
}

const storage = (down: boolean) =>
  db().command({
    collMod: 'operator_audit',
    validator: down ? { _id: { $exists: false } } : {},
    validationLevel: 'strict',
    validationAction: 'error',
  })

beforeAll(async () => {
  if (!enabled) return
  owner = await startFixture()
  expect((await api('login', { password, code: '000000' })).status).toBe(403)
  const previous = { ...config.cloud }
  const address = 'first-owner@example.invalid'
  const code = await issueEmailOtpCode(address)

  try {
    config.cloudAdmin.ownerId = undefined
    await expect(firstOwnerEmail(address, code)).rejects.toThrow()
    config.cloud.stopped = true
    config.cloud.enrollment = false
    await expect(firstOwnerEmail(address, 'invalid')).rejects.toThrow()
    const verified = await firstOwnerEmail(address, code)

    expect(verified).toMatch(/^[a-f0-9]{24}$/)
    expect(await adminStore().owners.countDocuments()).toBe(0)
    await expect(firstOwnerEmail(address, code)).rejects.toThrow()
  } finally {
    Object.assign(config.cloud, previous)
    config.cloudAdmin.ownerId = owner
  }
  const initial = await provisionOwner(password)

  useCredentials(initial)
})

// Give focused runs (for example just V16) the same authenticated setup.
beforeEach(async () => {
  if (enabled) await signIn()
})
afterEach(async () => {
  if (enabled) await api('logout')
})
afterAll(async () => {
  setSystemTime()
  if (enabled) await closeDb()
})

integration('V3 • private setup requires one live pinned account and separate MFA', async () => {
  const { owners } = adminStore()

  await expect(provisionOwner(password)).rejects.toThrow()
  const original = config.cloudAdmin.ownerId

  try {
    config.cloudAdmin.ownerId = undefined
    expect(() => privateConfig()).toThrow()
    config.cloudAdmin.ownerId = `${owner},${id()}`
    expect(() => privateConfig()).toThrow()
  } finally {
    config.cloudAdmin.ownerId = original
  }
  const { origin, host } = privateConfig()

  expect(
    (await ownerApi.request(`${origin}/api/dashboard`, { headers: { host, origin } })).status,
  ).toBe(403)
  expect((await api('dashboard', {}, 'ngertiin_session=workspace; admin=legacy')).status).toBe(401)
  expect(
    (await api('dashboard', {}, '', randomUUID(), { origin: 'https://workspace.invalid' })).status,
  ).toBe(403)
  expect((await api('dashboard', {}, '', randomUUID(), { host: 'other.invalid' })).status).toBe(403)
  expect((await api('login', { password, code: '00000x' })).status).toBe(400)
  expect((await api('login', { password: randomUUID(), code: step() })).status).toBe(403)
  expect((await api('login', { password, code: loginCode })).status).toBe(403)
  const record = (await owners.findOne({ _id: 'owner' }))!

  expect(JSON.stringify(record)).not.toContain(secret)
  expect(JSON.stringify(record)).not.toContain(codes[0]!)
  await db()
    .collection<{ _id: string; userId: string }>('operator_identity')
    .insertOne({ _id: 'conflicting', userId: id() })
  expect((await api('session')).status).toBe(403)
  await db().collection<{ _id: string }>('operator_identity').deleteOne({ _id: 'conflicting' })
  const live = await db()
    .collection('users')
    .findOne({ email: `${owner}@example.invalid` })

  await db()
    .collection('users')
    .updateOne({ _id: live!._id }, { $set: { deletedAt: new Date() } })
  expect((await api('dashboard')).status).toBe(403)
  await db()
    .collection('users')
    .updateOne({ _id: live!._id }, { $unset: { deletedAt: '' } })
  expect((await read()).codes).toBe(10)
})

integration(
  'V3 • revocation is immediate and recovery replaces the factor and all old sessions',
  async () => {
    const first = cookie

    await signIn()
    const view = await read()

    expect(view.sessions).toHaveLength(2)
    const ref = view.sessions.find((s) => !s.current)!.ref

    expect(
      (await api('change', action({ action: 'revoke', ref }, view.global.revision))).status,
    ).toBe(200)
    expect((await api('dashboard', {}, first)).status).toBe(401)
    const recovery = { password, recovery: codes[0] }
    const r = await api('recover', recovery)

    expect(r.status).toBe(200)
    const pending = (await r.json()) as { challenge: string; secret: string }

    expect((await api('session')).status).toBe(401)
    expect((await api('recover', recovery)).status).toBe(403)
    expect((await api('login', { password, code: step() })).status).toBe(403)
    const old = secret

    const finish = { challenge: pending.challenge, code: step(pending.secret) }
    const result = await api('confirm', finish)

    expect(result.status).toBe(200)
    useCredentials({
      secret: pending.secret,
      codes: ((await result.json()) as { codes: string[] }).codes,
    })
    expect((await api('confirm', finish)).status).toBe(403)
    expect(
      (
        await api('login', {
          password,
          code: totpCode(base32Decode(old), Math.floor(Date.now() / 30_000)),
        })
      ).status,
    ).toBe(403)
    await signIn()
    const dashboard = await read()

    expect(dashboard.sessions).toHaveLength(1)
    expect(dashboard.audit.some((a) => a.action === 'recovery_completed')).toBe(true)
    expect((await api('export')).status).not.toBe(200)
  },
)

integration(
  'V3 • missing audit stops grants and spending but not containment, settlement or revocation',
  async () => {
    const a = await fund(await customer())
    const b = await customer()
    const { accounts, periods, holds } = cloudStore()
    const { audit, stops } = adminStore()
    const period = (await periods.findOne({ teamId: a.teamId }))!
    const reserveOne = () =>
      cloudTransaction((tx) =>
        reserve(tx, period, {
          operationId: randomUUID(),
          amount: 100,
          unit: 'ai_nano_usd',
          deadline: new Date(Date.now() + 60_000),
          generation: 1,
          fence: 1,
        }),
      )
    const open = await reserveOne()
    const setup = await read()
    const stop = action({ action: 'stop', service: 'all' }, setup.global.revision)

    stop.caseRef = 'OPS-8800'
    delete stop.code
    let reopen: ActionInput

    await storage(true)
    try {
      expect((await api('dashboard')).status).toBe(503)
      expect((await api('change', action(grant(b)))).status).toBe(503)
      expect(await accounts.findOne({ _id: b.teamId })).toBeNull()
      await expect(reserveOne()).rejects.toThrow()
      expect(await holds.countDocuments({ teamId: a.teamId })).toBe(1)
      const emergency = await login(true)
      const restricted = (path: string, data: unknown = {}) => api(path, data, emergency.cookie)

      expect((await restricted('session')).status).toBe(200)
      expect((await restricted('dashboard')).status).toBe(403)
      expect((await restricted('change', action(grant(b)))).status).toBe(404)
      const response = await restricted('change', stop)

      expect(response.status).toBe(200)
      const receipt = (await response.json()) as { id: string; revision: number }

      expect(
        await stops.countDocuments({ code: receipt.id, action: 'stop', outcome: 'allowed' }),
      ).toBe(1)
      expect((await restricted('logout')).status).toBe(200)
      expect((await restricted('session')).status).toBe(401)
      await expect(reserveOne()).rejects.toThrow('paused')
      await cloudTransaction((tx) => closeHold(tx, open, { kind: 'released' }))
      reopen = action(
        { action: 'reopen', service: 'all', stopId: receipt.id, reconciled: true },
        receipt.revision,
      )
      expect((await api('change', reopen)).status).toBe(503)
    } finally {
      await storage(false)
    }
    await expect(reserveOne()).rejects.toThrow('paused')
    const stopped = await read({ lookup: stop.caseRef, auditCase: stop.caseRef })

    expect(stopped.matchedRef).toBe(stop.caseRef)
    expect(stopped.detail).toBeUndefined()
    expect(stopped.audit.some((r) => r.action === 'stop' && r.independent)).toBe(true)
    expect((await api('change', { ...reopen, code: undefined })).status).toBe(403)
    expect(
      (await api('change', { ...reopen, command: { ...reopen.command, reconciled: false } }))
        .status,
    ).toBe(400)
    expect((await api('change', { ...reopen, code: step() })).status).toBe(200)
    expect(await audit.countDocuments({ action: 'reopen', outcome: 'allowed' })).toBe(1)
    expect((await reserveOne()).state).toBe('reserved')
  },
)

integration(
  'V3 / V15 • a private grant posts once across retries, rejects stale and self-directed changes',
  async () => {
    const a = await customer()
    const b = await customer(owner)
    const { periods, journal } = cloudStore()
    const key = randomUUID()
    const data = action(grant(a))
    const [r1, r2] = await Promise.all([
      api('change', data, cookie, key),
      api('change', data, cookie, key),
    ])

    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    expect(await r1.json()).toEqual(await r2.json())
    expect(await periods.countDocuments({ teamId: a.teamId })).toBe(1)
    expect(await journal.countDocuments({ teamId: a.teamId, kind: 'grant' })).toBe(2)
    expect((await api('change', { ...data, reason: 'safety' }, cookie, key)).status).toBe(409)
    expect((await api('change', data)).status).toBe(409)
    expect((await api('change', action(grant(b)))).status).toBe(403)
    expect((await api('change', action({ ...grant(b), userId: b.contactId }))).status).toBe(403)
    expect((await api('change', action({ ...grant(await customer()), credits: 151 }))).status).toBe(
      403,
    )
    expect(await periods.countDocuments({ teamId: b.teamId })).toBe(0)
    const byEmail = await read({ lookup: `${a.userId}@example.invalid` })

    expect(byEmail.detail?.team.id).toBe(a.teamId)
    expect(byEmail.detail?.members.some((m) => m.match && m.id === a.userId)).toBe(true)
    expect((await api('dashboard', { lookup: privateContent })).status).toBe(400)
    expect((await api('dashboard', { teamId: b.teamId, lookup: a.userId })).status).toBe(404)
    expect(
      (await api('change', { ...data, command: { action: 'promote', userId: owner } })).status,
    ).toBe(400)
    const denied = await read({ teamId: b.teamId, auditAction: 'grant', auditCase: 'OPS-1001' })

    expect(denied.audit.some((r) => r.code === 'self_adjustment' && r.outcome === 'denied')).toBe(
      true,
    )
  },
)

integration(
  'V6 • quarantine is generation-bound, stops remain pending until observed and release never resumes',
  async () => {
    const a = await fund(await customer())
    const b = await fund(await customer())
    const { teamId, userId } = a
    const { machine, finishPause } = await computer(a)
    const target = { teamId, allocationId: machine._id, generation: machine.generation }
    const quarantine = { action: 'quarantine' as const, ...target }

    expect((await api('change', action({ ...quarantine, teamId: b.teamId }))).status).toBe(409)
    expect((await api('change', action({ ...quarantine, generation: 99 }))).status).toBe(409)
    expect((await api('change', action(quarantine))).status).toBe(200)
    let view = await read({ teamId })

    expect(view.computers[0]?.state).toBe('pausing')
    expect(view.computers[0]?.quarantined).toBe(true)
    const release = { action: 'release' as const, ...target, reconciled: true as const }

    expect((await api('change', action(release, 1))).status).toBe(409)
    await finishPause()
    const resume = () =>
      claimComputer(input(teamId, userId), {
        revision: 2,
        seconds: 200,
        modelPayer: 'cloud',
        resume: { allocationId: machine._id, generation: machine.generation },
      })

    await expect(resume()).rejects.toThrow()
    expect((await api('change', action(release, 1))).status).toBe(200)
    view = await read({ teamId })
    expect(view.computers[0]?.state).toBe('paused')
    expect(view.computers[0]?.quarantined).toBe(false)
    expect(await cloudStore().events.countDocuments({ teamId, kind: 'resume' })).toBe(0)
    expect(
      (await api('change', action({ action: 'suspend', teamId, userId, hours: 6 }, 2))).status,
    ).toBe(200)
    await expect(resume()).rejects.toThrow('paused')
    expect((await cloudSummary({ teamId: b.teamId, userId: b.userId })).seat).toBe('active')
    expect(
      (await api('change', action({ action: 'restore', teamId, userId, reconciled: true }, 3)))
        .status,
    ).toBe(200)
    expect(
      (await api('change', action({ action: 'limits', teamId, credits: 0, seconds: 3600 }, 4)))
        .status,
    ).toBe(200)
    await expect(resume()).rejects.toThrow('No remaining AI')
    expect(
      (await api('change', action({ action: 'limits', teamId, credits: 151, seconds: 3600 }, 5)))
        .status,
    ).toBe(403)
    expect((await read({ teamId: b.teamId })).computers).toHaveLength(0)
  },
)

integration(
  'V15 • a correction references one debit, cannot be split, exceed the solo cap or adjust owner usage',
  async () => {
    const a = await fund(await customer())
    const b = await fund(await customer(owner))
    const createDebit = async (teamId: string, credits: number) => {
      const period = (await cloudStore().periods.findOne({ teamId }))!
      const amount = credits * CREDIT
      const operationId = randomUUID()

      await cloudTransaction(async (tx) => {
        const hold = await reserve(tx, period, {
          operationId,
          amount,
          unit: 'ai_nano_usd',
          generation: 1,
          fence: 1,
          deadline: new Date(Date.now() + 60_000),
        })

        await closeHold(tx, hold, {
          kind: 'settled',
          receipt: { reference: randomUUID(), actual: amount, at: tx.now },
        })
      })
      const entry = (await cloudStore().journal.findOne({ teamId, operationId, kind: 'debit' }))!
      const bucket = (await cloudStore().buckets.findOne({ _id: entry.bucketId }))!

      return {
        action: 'reverse' as const,
        teamId,
        debitId: entry._id,
        bucketRevision: bucket.revision,
        amount,
      }
    }
    const big = await createDebit(a.teamId, 11)

    expect((await api('change', action(big))).status).toBe(403)
    expect((await api('change', action({ ...big, amount: CREDIT }))).status).toBe(403)
    const debit = await createDebit(a.teamId, 2)
    const key = randomUUID()
    const data = action(debit)
    const response = await api('change', data, cookie, key)

    expect(response.status).toBe(200)
    expect(await (await api('change', data, cookie, key)).json()).toEqual(await response.json())
    expect(
      (
        await api(
          'change',
          action({ ...debit, amount: 1, bucketRevision: debit.bucketRevision + 1 }, 1),
        )
      ).status,
    ).toBe(409)
    expect((await api('change', action({ ...debit, teamId: b.teamId }))).status).toBe(404)
    expect((await api('change', action(await createDebit(b.teamId, 1)))).status).toBe(403)
    const view = await read({ teamId: a.teamId })

    expect(view.detail?.postings.filter((r) => r.source === debit.debitId).length).toBe(1)
    expect(view.detail?.balances.find((row) => row.unit === 'ai_nano_usd')?.used).toBe(11 * CREDIT)
  },
)

integration(
  'V16 • asleep Routine refusal creates one Inbox notice, email job and support reference without a wake',
  async () => {
    const a = await fund(await customer(), 1)
    const { teamId, userId } = a
    const b = await customer()
    const { machine, start, conversation, finishPause, routine } = await computer(a)
    const lease = await start('not-displayed-worker')
    const call = await reserveCall(lease, 'call', privateContent, {
      inputLimit: 8000,
      outputLimit: 10000,
      minimumOutput: 1,
    })

    expect(await dispatchCall({ ...lease, holdId: call._id })).toBe(true)
    await settleCall(
      { ...lease, holdId: call._id },
      {
        reference: privateContent,
        actual: call.amount,
        supplierNanoUsd: 3500,
        tokens: 1290,
        at: new Date(),
      },
    )
    await finishRun(lease)
    await requestPause({ teamId, userId }, machine._id, machine.generation)
    await finishPause()
    const trigger = await routine()
    const before = Date.now()
    const priorCount = await cloudStore().events.countDocuments({ teamId })

    await expect(fireTrigger(trigger, undefined, { runKind: 'scheduled' })).rejects.toThrow(
      'No AI credits',
    )
    await expect(guardCloudRoutine(trigger, conversation)).rejects.toThrow('No AI credits')
    expect((await agentTriggers().findOne({ _id: trigger._id }))?.enabled).toBe(false)
    expect(await cloudStore().events.countDocuments({ teamId })).toBe(priorCount)
    const summary = await cloudSummary({ teamId, userId })

    expect(summary.notices).toHaveLength(1)
    expect(summary.computer?.state).toBe('paused')
    const ref = summary.notices![0]!.ref

    expect((await cloudSummary({ teamId, userId: a.contactId })).notices).toBeUndefined()
    const view = await read({ lookup: ref })

    expect(view.matchedRef).toBe(ref)
    expect(view.teams.map((t) => t.id)).toEqual([teamId])
    expect(JSON.stringify(view)).not.toContain(b.teamId)
    expect(view.detail?.team.id).toBe(teamId)
    expect(view.overview.firstRuns).toBe(1)
    expect(view.overview.tokens).toBe(1290)
    expect(view.overview.supplierNanoUsd).toBe(3500)
    const incident = view.cases[0]!

    expect(incident.reason).toBe('managed_ai_exhausted')
    expect(incident.generation).toBe(machine.generation)
    expect(incident.operation).toBe(
      view.detail?.holds.find((h) => h.unit === 'ai_nano_usd')?.operation,
    )
    expect(
      incident.notices.map((n) => n.state).sort((first, second) => first.localeCompare(second)),
    ).toEqual(['queued', 'recorded'])
    expect(incident.notices.every((n) => Date.parse(n.at) - before < 60_000)).toBe(true)
    expect((await api('dashboard', { teamId: b.teamId, lookup: ref })).status).toBe(404)
    const ack = {
      action: 'incident' as const,
      teamId,
      ref,
      caseRevision: 1,
      state: 'acknowledged' as const,
      next: 'review_balance' as const,
    }

    expect((await api('change', { ...action(ack), caseRef: ref })).status).toBe(200)
    expect(
      (
        await api('change', {
          ...action({ ...ack, state: 'resolved', next: 'reconciled', caseRevision: 2 }, 1),
          caseRef: ref,
        })
      ).status,
    ).toBe(200)
    expect((await read({ lookup: ref })).cases[0]?.state).toBe('resolved')
    await adminStore().notifications.updateOne(
      { ref, kind: 'email' },
      { $set: { state: 'failed' } },
    )
    await recoverCloud()
    await recoverCloud()
    const reopened = await read({ lookup: ref })

    expect(reopened.cases).toHaveLength(1)
    expect(reopened.cases[0]?.state).toBe('open')
    expect(reopened.cases[0]?.revision).toBe(4)
    expect(reopened.cases[0]?.next).toBe('contact_customer')
    expect(reopened.cases[0]?.notices).toHaveLength(2)
    expect((await agentTriggers().findOne({ _id: trigger._id }))?.enabled).toBe(false)
    expect(await cloudStore().events.countDocuments({ teamId, kind: 'resume' })).toBe(0)
  },
)

integration(
  'V3 / V6 • an emergency stop fences queued starts until cleanup and journal reconciliation',
  async () => {
    const s = await fund(await customer())
    const { teamId, userId } = s
    const { allocations, events, buckets } = cloudStore()
    const creation = await claimComputer(input(teamId, userId), {
      revision: 2,
      seconds: 120,
      modelPayer: 'cloud',
    })
    const queued = (await events.findOne({ teamId, kind: 'provision' }))!
    const stop = await api('change', action({ action: 'stop', service: 'provisioning', teamId }))

    expect(stop.status).toBe(200)
    const stopId = ((await stop.json()) as { id: string }).id
    const reopen = {
      action: 'reopen' as const,
      service: 'provisioning' as const,
      teamId,
      stopId,
      reconciled: true as const,
    }

    await expect(claimCommand(queued._id, 'test')).rejects.toThrow('paused')
    expect((await api('change', action(reopen, 1))).status).toBe(409)
    await recoverCloud()
    expect((await allocations.findOne({ _id: creation.id }))?.state).toBe('deleted')
    const filter = { teamId, unit: 'computer_seconds' as const }

    await buckets.updateOne(filter, { $inc: { included: 1 } })
    expect((await api('change', action(reopen, 1))).status).toBe(409)
    await buckets.updateOne(filter, { $inc: { included: -1 } })
    expect((await api('change', action(reopen, 1))).status).toBe(200)
    expect(await claimCommand(queued._id, 'test')).toBeNull()
    expect(await allocations.countDocuments({ teamId, live: true })).toBe(0)
  },
)

integration(
  'V6 • draining a worker refuses new starts while pause evidence still settles',
  async () => {
    const s = await fund(await customer())
    const { teamId } = s
    const { machine, start, finishPause } = await computer(s)
    const lease = await start('draining-private-worker')
    const { computers } = await read({ teamId })
    const worker = computers[0]!.worker!

    expect(worker).not.toBe(lease.worker)
    const target = { teamId, allocationId: machine._id, generation: machine.generation }

    expect((await api('change', action({ ...target, worker, action: 'drain' }))).status).toBe(200)
    await finishRun(lease)
    await expect(start(lease.worker)).rejects.toThrow()
    expect((await api('change', action({ ...target, action: 'pause' }, 1))).status).toBe(200)
    await finishPause()
    const other = await fund(await customer())

    await claimComputer(input(other.teamId, other.userId), {
      revision: 2,
      seconds: 100,
      modelPayer: 'cloud',
    })
    const queued = (await cloudStore().events.findOne({ teamId: other.teamId, kind: 'provision' }))!

    expect(await claimCommand(queued._id, lease.worker)).toBeNull()
    expect(
      (await api('change', action({ teamId: other.teamId, action: 'suspend', hours: 4 }))).status,
    ).toBe(200)
    expect((await cloudStore().events.findOne({ _id: queued._id }))?.state).toBe('done')
    expect(
      (
        await api(
          'change',
          action({ teamId: other.teamId, action: 'restore', reconciled: true }, 1),
        )
      ).status,
    ).toBe(200)
    expect(
      await cloudStore().allocations.countDocuments({ teamId: other.teamId, live: true }),
    ).toBe(0)
  },
)

function installBudget() {
  const prior = config.cloud.budget
  const budget: NonNullable<typeof config.cloud.budget> = {
    start: new Date(Date.now() - 86400_000).toISOString(),
    end: new Date(Date.now() + 7 * 86400_000).toISOString(),
    computerReserveCents: 1,
    aiReserveCents: 1,
    aiCents: 90000,
    computerCents: 2500,
  }

  config.cloud.budget = budget

  return {
    setUsageLimit(cents?: number) {
      budget.computerUsageCents = cents
    },
    setLimit(cents: number) {
      budget.aiCents = cents
    },
    restore() {
      config.cloud.budget = prior
    },
  }
}

integration(
  'V3 • full allowance commitments trigger 80% alerts and 95% automatic grant and provisioning stops',
  async () => {
    const s = await customer()
    const other = await customer()
    const issue = async (sample: typeof s) => api('change', action({ ...grant(sample), days: 5 }))

    const budget = installBudget()

    try {
      const baseline = (await read()).budget

      expect(baseline.status).toBe('warning')
      const usageCents = Math.ceil(baseline.listCost / CREDIT) + 1

      budget.setUsageLimit(usageCents)
      const limited = (await read()).budget

      expect(limited.computer.committed).toBe(baseline.computer.committed)
      expect(limited.computerUsage?.committed).toBe(baseline.listCost + CREDIT)
      expect((await issue(s)).status).toBe(403)
      expect(await cloudStore().periods.countDocuments({ teamId: s.teamId })).toBe(0)
      budget.setUsageLimit()
      await recoverCloud()
      expect((await read()).cases.some((i) => i.kind === 'budget_warning')).toBe(true)
      const amount = Math.ceil(baseline.ai.committed / CREDIT)

      budget.setLimit(amount + 99)
      expect((await issue(s)).status).toBe(403)
      expect(await cloudStore().periods.countDocuments({ teamId: s.teamId })).toBe(0)
      budget.setLimit(Math.ceil((amount + 100) / 0.96))
      expect((await issue(s)).status).toBe(200)
      const snapshot = await read()

      expect(snapshot.budget.status).toBe('stopped')
      expect(snapshot.cases.some((i) => i.kind === 'budget_stop')).toBe(true)
      expect((await issue(other)).status).toBe(403)
      await expect(
        claimComputer(input(s.teamId, s.userId), { revision: 2, seconds: 10, modelPayer: 'cloud' }),
      ).rejects.toThrow('budget')
      expect(await cloudStore().allocations.countDocuments({ teamId: s.teamId })).toBe(0)
    } finally {
      budget.restore()
    }
  },
)

integration(
  'V3 • case and audit cursors keep tied timestamps stable and honor the selected team',
  async () => {
    const a = await customer()
    const b = await customer()
    const { teamId, userId } = a
    const { incidents, audit, stops } = adminStore()
    // The sign-in clock is frozen. Keep the tied fixture rows older than
    // the audit entry written by viewing the first page itself.
    const at = new Date(Date.now() - 1000)
    const items = Array.from({ length: 54 }, (_, i) => ({
      _id: randomUUID(),
      teamId,
      userId,
      kind: 'setup_failed' as const,
      revision: 1,
      at,
      state: i === 0 ? ('resolved' as const) : ('open' as const),
      ref: `NG-${i.toString(16).toUpperCase().padStart(16, '0')}`,
    }))

    await incidents.insertMany(items)
    const first = await read({ teamId })
    const second = await read({ teamId, beforeCase: first.nextCase })

    expect(first.cases).toHaveLength(50)
    expect(second.cases).toHaveLength(3)
    expect(second.nextCase).toBeUndefined()
    expect(new Set([...first.cases, ...second.cases].map((row) => row.ref)).size).toBe(53)
    const resolved = await read({ teamId, caseState: 'resolved' })

    expect(resolved.cases.map((row) => row.ref)).toEqual([items[0]!.ref])
    const selected = await read({ teamId, lookup: items[0]!.ref })

    expect(selected.cases.some((row) => row.state === 'resolved')).toBe(true)
    const caseRef = 'OPS-998877'
    const events = items.map((_, i) => ({
      _id: randomUUID(),
      at,
      actor: 'owner' as const,
      teamId,
      action: i % 2 ? 'stop' : 'reopen',
      outcome: 'allowed' as const,
      caseRef,
    }))

    await audit.insertMany(events.filter((row) => row.action === 'reopen'))
    await stops.insertMany(events.filter((row) => row.action === 'stop'))
    const page = await read({ lookup: caseRef, auditCase: caseRef })

    expect(page.detail?.team.id).toBe(teamId)
    expect(page.moreAudit).toBe(true)
    const last = page.audit.at(-1)!
    const next = await read({ teamId, auditCase: caseRef, before: { at: last.at, id: last.id } })

    expect(next.moreAudit).toBe(false)
    expect([...page.audit, ...next.audit].map((row) => row.id)).toEqual(
      events.map((row) => row._id).sort((left, right) => right.localeCompare(left)),
    )
    expect((await api('dashboard', { teamId: b.teamId, lookup: caseRef })).status).toBe(404)
    await stops.insertOne({ ...events[1]!, _id: randomUUID(), teamId: b.teamId })
    const shared = await read({ lookup: caseRef, auditCase: caseRef })

    expect(shared.detail).toBeUndefined()
    expect(
      (await read({ teamId: b.teamId, lookup: caseRef, auditAction: 'stop' })).audit,
    ).toHaveLength(1)
  },
)
integration('V6 • managed AI cannot reopen over a queued, cloud-funded Computer', async () => {
  const s = await fund(await customer())
  const { teamId, userId } = s
  const creation = await claimComputer(input(teamId, userId), {
    revision: 2,
    seconds: 120,
    modelPayer: 'cloud',
  })
  const stopped = await api('change', action({ action: 'stop', service: 'ai', teamId }))

  expect(stopped.status).toBe(200)
  const { id: stopId } = (await stopped.json()) as { id: string }
  const reopen = {
    action: 'reopen' as const,
    service: 'ai' as const,
    teamId,
    stopId,
    reconciled: true as const,
  }

  expect((await api('change', action(reopen, 1))).status).toBe(409)
  await recoverCloud()
  expect((await cloudStore().allocations.findOne({ _id: creation.id }))?.state).toBe('deleted')
  expect((await api('change', action(reopen, 1))).status).toBe(200)
})

integration(
  'V3 • key rotation is a single secret-free request that only manager evidence can confirm',
  async () => {
    const view = await read()
    const rotationInput = {
      ...action({ action: 'rotation', model: 'flash-v1' }, view.global.revision),
      caseRef: 'OPS-9942',
    }
    const key = randomUUID()
    const sent = await api('change', rotationInput, cookie, key)

    expect(sent.status).toBe(200)
    const receipt = (await sent.json()) as { id: string; revision: number }

    expect(await (await api('change', rotationInput, cookie, key)).json()).toEqual(receipt)
    const job = await adminStore().rotations.findOne({ _id: receipt.id })

    expect(job?.destination).toBe('secret_manager')
    expect(job?.state).toBe('queued')
    expect(JSON.stringify(job)).not.toContain(secret)
    expect(JSON.stringify(job)).not.toContain(password)
    const current = await read()

    expect(current.credential.ref).toBe(job!.ref)
    expect(current.credential.state).toBe('queued')
    expect(JSON.stringify(current)).not.toContain(receipt.id)
    expect((await api('change', action(rotationInput.command, receipt.revision))).status).toBe(409)
    expect(await adminStore().rotations.countDocuments()).toBe(1)
    const ref = job!.ref
    const ack = {
      action: 'incident' as const,
      ref,
      caseRevision: 1,
      state: 'acknowledged' as const,
      next: 'monitor' as const,
    }

    expect((await api('change', { ...action(ack, receipt.revision), caseRef: ref })).status).toBe(
      200,
    )
    const close = {
      ...action(
        { ...ack, caseRevision: 2, next: 'reconciled', state: 'resolved' },
        receipt.revision + 1,
      ),
      caseRef: ref,
    }

    expect((await api('change', close)).status).toBe(409)
    expect(
      (await api('change', { ...close, command: { ...close.command, confirmedAt: new Date() } }))
        .status,
    ).toBe(400)
    // A separate synthetic manager reports metadata. Unknown fields never reach the owner.
    await db()
      .collection<{ _id: string; state: string; confirmedAt: Date; payload: string }>(
        'operator_rotation_requests',
      )
      .updateOne(
        { _id: receipt.id },
        { $set: { state: 'confirmed', confirmedAt: new Date(), payload: privateContent } },
      )
    expect((await read()).credential.state).toBe('confirmed')
    expect((await api('change', close)).status).toBe(200)
    expect((await read()).credential.ref).toBeUndefined()
  },
)

integration(
  'V3 / V6 • a historical case retains stop evidence and cannot act on a replacement generation',
  async () => {
    const s = await fund(await customer())
    const { teamId, userId } = s
    const { machine, finishPause } = await computer(s)
    const { intervals, journal, allocations } = cloudStore()
    const allocationId = machine._id
    const generation = machine.generation
    const interval = await intervals.findOne({ teamId, allocationId, generation })

    if (!interval) throw new Error('Missing interval')
    await requestPause({ teamId, userId }, allocationId, generation)
    const ticket = await cloudTransaction((tx) =>
      openIncident(tx, s, randomUUID(), {
        kind: 'stop_pending',
        allocationId,
        generation,
        operationId: interval._id,
      }),
    )

    setSystemTime(new Date(Date.now() + 4500))
    await finishPause()
    const claim = await claimComputer(input(teamId, userId), {
      revision: 2,
      seconds: 220,
      modelPayer: 'cloud',
      resume: { allocationId, generation },
    })
    const current = await read({ lookup: ticket.ref })
    const linked = current.cases.find((i) => i.ref === ticket.ref)

    const closed = await intervals.findOne({ _id: interval._id })

    expect(closed?.open).toBe(false)
    expect(linked?.interval?.customerSeconds).toBe(0)
    expect(linked?.interval?.supplierSeconds).toBeGreaterThan(0)
    expect(closed?.cutoff.getTime()).toBeLessThan(interval.cutoff.getTime())
    expect(linked?.interval?.stopped).toBe(closed?.stoppedAt?.toISOString())
    expect(linked?.interval?.cutoff).toBe(closed?.cutoff.toISOString())
    expect(current.computers[0]?.generation).toBe(generation + 1)
    const stop = { action: 'pause' as const, teamId, allocationId, generation: claim.revision }

    expect((await api('change', { ...action(stop), caseRef: ticket.ref })).status).toBe(409)
    expect((await allocations.findOne({ _id: allocationId }))?.desired).toBe('running')
    const row = current.detail?.postings.find((p) => p.operation === linked?.operation)

    if (!row) throw new Error('Missing usage entry')
    const flag = { action: 'flag' as const, entryId: row.id, teamId }
    const elsewhere = await customer()

    expect((await api('change', action({ ...flag, teamId: elsewhere.teamId }))).status).toBe(404)
    const before = await journal.countDocuments({ teamId })
    const key = randomUUID()
    const payload = { ...action(flag), caseRef: ticket.ref }
    const flagged = await api('change', payload, cookie, key)

    expect(flagged.status).toBe(200)
    expect(await (await api('change', payload, cookie, key)).json()).toEqual(await flagged.json())
    expect(await journal.countDocuments({ teamId })).toBe(before)
    expect(
      (await read({ teamId })).cases.filter(
        (i) => i.kind === 'ledger_mismatch' && i.operation === row.operation,
      ),
    ).toHaveLength(1)
  },
)
integration('V3 • stale sessions cannot read, stop work or replay changes', async () => {
  const scope = await customer()
  const submit = action({ action: 'stop', service: 'ai', teamId: scope.teamId })
  const key = randomUUID()

  expect((await api('change', submit, cookie, key)).status).toBe(200)
  setSystemTime(new Date(Date.now() + 30 * 60_000 + 1000))
  expect((await api('session')).status).toBe(401)
  expect((await api('change', submit, cookie, key)).status).toBe(401)
  expect((await api('change', action({ action: 'stop', service: 'all' }))).status).toBe(401)
  await signIn()
  const session = (await read()).sessions.find((r) => r.current)

  if (!session) throw new Error('Missing session')
  const time = Date.parse(session.expires)

  await adminStore().sessions.updateOne(
    { ref: session.ref },
    { $set: { seen: new Date(time - 1000) } },
  )
  setSystemTime(new Date(time + 1))
  expect((await api('dashboard')).status).toBe(401)
})

async function readApplications() {
  const response = await api('dashboard', { waitlist: {} })

  expect(response.status).toBe(200)

  return ((await response.json()) as Dashboard).waitlist!
}

integration(
  'Private waitlist • invite, replace, revoke and activate only the verified address',
  async () => {
    const email = 'founder@example.invalid'
    const invite = { action: 'invite', email } as const
    const list = async () => (await readApplications()).rows.find((row) => row.email === email)
    const periods = await cloudStore().periods.countDocuments()

    await waitlist().insertOne({ _id: email, createdAt: new Date(), useCase: privateContent })
    const initial = await read()
    const revision = initial.global.revision

    expect(initial.waitlist).toBeUndefined()
    expect((await api('dashboard', { waitlist: {} }, '')).status).toBe(401)
    expect((await api('dashboard', { waitlist: {}, teamId: id() })).status).toBe(400)
    expect((await list())?.status).toBe('waiting')
    await expect(assertSignupAllowed(email)).rejects.toThrow()
    expect((await api('change', action({ ...invite, email: 'invalid' }, revision))).status).toBe(
      400,
    )
    expect((await api('change', action(invite, revision, loginCode))).status).toBe(403)

    const key = randomUUID()
    const request = action(invite, revision)
    const first = await api('change', request, cookie, key)

    expect(first.status).toBe(200)
    const receipt = (await first.json()) as { id: string; revision: number }

    expect(await (await api('change', request, cookie, key)).json()).toEqual(receipt)
    expect((await api('change', action(invite, receipt.revision))).status).toBe(409)
    expect(await list()).toMatchObject({
      status: 'invited',
      delivery: 'simulated',
      invitationId: receipt.id,
    })
    const sent = (await waitlist().findOne({ _id: email }))?.firstInviteSentAt

    expect(sent).toBeInstanceOf(Date)
    await expect(assertSignupAllowed('wrong@example.invalid')).rejects.toThrow()
    expect(await assertSignupAllowed(email)).toBe(receipt.id)

    await waitlist().updateOne({ _id: email }, { $set: { 'invitation.expiresAt': new Date(0) } })
    expect((await list())?.status).toBe('expired')
    await expect(assertSignupAllowed(email)).rejects.toThrow()
    const resend = action(
      { action: 'resend_invite', email, invitationId: receipt.id },
      receipt.revision,
    )
    const replacement = await api('change', resend)

    expect(replacement.status).toBe(200)
    const next = (await replacement.json()) as { id: string; revision: number }

    expect(next.id).not.toBe(receipt.id)
    expect((await waitlist().findOne({ _id: email }))?.firstInviteSentAt).toEqual(sent)
    const revoke = { action: 'revoke_invite', email, invitationId: next.id } as const
    const code = await issueEmailOtpCode(email)

    expect((await api('change', action(revoke, next.revision))).status).toBe(200)
    expect((await list())?.status).toBe('revoked')
    await expect(verifyEmailOtp(email, code)).rejects.toMatchObject({ code: 'signup_not_allowed' })

    expect((await api('change', action(invite, next.revision + 1))).status).toBe(200)
    await verifyEmailOtp(email, await issueEmailOtpCode(email))
    expect(await list()).toMatchObject({ status: 'verified', verified: expect.any(String) })
    await expect(assertSignupAllowed(email)).rejects.toThrow()
    expect((await api('change', action(invite, next.revision + 2))).status).toBe(409)
    expect(await cloudStore().periods.countDocuments()).toBe(periods)
    await read()
  },
  30_000,
)

integration(
  'Private waitlist • invitations require time and capacity for the full trial',
  async () => {
    const day = 86_400_000
    const email = 'window@example.invalid'
    const invite = { action: 'invite', email } as const
    const { revision } = (await read()).global
    const budget = installBudget()

    try {
      await waitlist().insertOne({ _id: email, createdAt: new Date() })
      const window = config.cloud.budget!

      window.end = new Date(Date.now() + 29 * day).toISOString()
      expect((await readApplications()).canInvite).toBe(false)
      expect((await api('change', action(invite, revision))).status).toBe(403)
      expect((await waitlist().findOne({ _id: email }))?.invitation).toBeUndefined()

      window.start = new Date(Date.now() - 60_000).toISOString()
      window.end = new Date(Date.now() + 31 * day - 60_000).toISOString()
      const deadline = new Date(Date.parse(window.end) - 30 * day).toISOString()

      budget.setLimit(150)
      expect((await readApplications()).canInvite).toBe(false)
      expect((await api('change', action(invite, revision))).status).toBe(403)
      budget.setLimit(90000)
      budget.setUsageLimit(100)
      expect((await readApplications()).canInvite).toBe(false)
      budget.setUsageLimit()
      expect(await readApplications()).toMatchObject({ canInvite: true, inviteUntil: deadline })
      const initial = (await read()).budget.ai.committed
      const response = await api('change', action(invite, revision))

      expect(response.status).toBe(200)
      const { id: invitationId } = (await response.json()) as { id: string }
      const saved = await waitlist().findOne({ _id: email })

      expect(saved?.invitation?.expiresAt.toISOString()).toBe(deadline)
      expect((await read()).budget.ai.committed).toBe(initial + 150 * CREDIT)
      budget.setLimit(150)
      const resend = { action: 'resend_invite', email, invitationId } as const
      const revoke = { action: 'revoke_invite', email, invitationId } as const

      expect((await api('change', action(resend, revision + 1))).status).toBe(403)
      expect((await api('change', action(revoke, revision + 1))).status).toBe(200)
      expect((await read()).budget.ai.committed).toBe(initial)
    } finally {
      budget.restore()
    }
  },
)

integration(
  'Private waitlist • one approval reserves capacity through verification and funds only the first workspace',
  async () => {
    const budget = installBudget()
    const provider = config.cloud.aiProvider
    const { periods, allocations } = cloudStore()

    try {
      config.cloud.budget!.end = new Date(Date.now() + 35 * 86400_000).toISOString()
      config.cloud.aiProvider = {
        baseUrl: 'https://example.invalid',
        model: 'fixture',
        credentialVersion: 1,
        location: 'Test',
        getApiKey: () => 'fixture',
      }
      const baseline = (await read()).budget.ai.committed
      const members = []

      for (const email of ['one@example.invalid', 'two@example.invalid']) {
        const { budget: before, global } = await read()
        const reserved = before.ai.committed + 150 * CREDIT

        budget.setLimit(Math.ceil(reserved / CREDIT / 0.95) + 1)
        await waitlist().insertOne({ _id: email, createdAt: new Date() })
        const invite = await api('change', action({ action: 'invite', email }, global.revision))

        expect(invite.status).toBe(200)
        const { id: invitationId, revision } = (await invite.json()) as {
          id: string
          revision: number
        }
        const list = await readApplications()

        expect(list.canInvite).toBe(false)
        expect(list.rows.find((row) => row.email === email)?.resendUntil).toBeDefined()
        const resend = await api(
          'change',
          action({ action: 'resend_invite', email, invitationId }, revision),
        )

        expect(resend.status).toBe(200)
        const user = await verifyEmailOtp(email, await issueEmailOtpCode(email))

        expect((await read()).budget.ai.committed).toBe(reserved)
        expect(await periods.countDocuments({ userId: user.id })).toBe(0)
        budget.setLimit(1)
        await expect(createTeamForUser(user.id, 'Private')).rejects.toMatchObject({
          code: 'budget_exhausted',
        })
        expect(await getMyTeams(user.id)).toHaveLength(0)
        budget.setLimit(Math.ceil(reserved / CREDIT / 0.95) + 1)
        const team = await createTeamForUser(user.id, 'Private')
        const member = { teamId: team.id, userId: user.id }

        members.push(member)
        expect(await cloudSummary(member)).toMatchObject({
          trial: 'granted',
          seat: 'active',
          actions: { managedAI: true, checkout: false },
          offer: { accepted: false },
          computer: null,
        })
        expect((await read()).budget.ai.committed).toBe(reserved)
        expect(await allocations.countDocuments({ teamId: team.id })).toBe(0)
        expect(
          await adminStore().audit.countDocuments({
            teamId: team.id,
            action: 'activate_trial',
            actor: 'system',
          }),
        ).toBe(1)
        const other = await createTeamForUser(user.id, 'Other')

        expect((await cloudSummary({ ...member, teamId: other.id })).trial).toBeUndefined()
        expect(await periods.countDocuments({ userId: user.id })).toBe(1)
      }
      expect((await read()).budget.ai.committed).toBe(baseline + 300 * CREDIT)
      await expect(
        cloudSummary({ ...members[0]!, teamId: members[1]!.teamId }),
      ).rejects.toMatchObject({ code: 'not_found' })
    } finally {
      config.cloud.aiProvider = provider
      budget.restore()
    }
  },
  30_000,
)

integration(
  'Private waitlist • legacy invitations require manual funding and keep separate seats',
  async () => {
    const { periods, accounts, allocations } = cloudStore()
    const baseline = (await readApplications()).funnel

    async function enroll(email: string) {
      await waitlist().insertOne({ _id: email, createdAt: new Date() })
      const { global } = await read()
      const invitation = await api('change', action({ action: 'invite', email }, global.revision))

      expect(invitation.status).toBe(200)
      const { id: invitationId } = (await invitation.json()) as { id: string }

      await waitlist().updateOne({ _id: email }, { $unset: { 'invitation.trialApproval': '' } })
      if (email === 'alpha@example.invalid')
        await waitlist().updateOne(
          { _id: email },
          { $set: { 'invitation.delivery': 'unknown' }, $unset: { firstInviteSentAt: '' } },
        )
      const user = await verifyEmailOtp(email, await issueEmailOtpCode(email))
      const team = await createTeamForUser(user.id, privateContent)
      const member = { userId: user.id, teamId: team.id }

      expect(team.ownerID).toBe(user.id)
      expect(await getTeamMembership(owner, team.id)).toBeNull()
      expect(await getMyTeams(user.id)).toHaveLength(1)
      expect(await cloudSummary(member)).toMatchObject({
        trial: 'pending',
        period: null,
        meters: [],
      })
      expect(await accounts.findOne({ _id: team.id })).toBeNull()

      return { ...member, invitationId, email }
    }
    const a = await enroll('alpha@example.invalid')
    const b = await enroll('beta@example.invalid')

    expect(a.teamId).not.toBe(b.teamId)
    await expect(cloudSummary({ userId: a.userId, teamId: b.teamId })).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(cloudSummary({ userId: b.userId, teamId: a.teamId })).rejects.toMatchObject({
      code: 'not_found',
    })
    const other = await createTeamForUser(a.userId, 'Another workspace')

    expect((await cloudSummary({ userId: a.userId, teamId: other.id })).trial).toBeUndefined()
    const ready = (await readApplications()).rows

    expect(ready.find((r) => r.email === a.email)).toMatchObject({
      status: 'ready',
      workspace: { teamId: a.teamId },
    })
    const command = ({ teamId, invitationId }: typeof a) => ({
      action: 'activate_trial' as const,
      teamId,
      invitationId,
    })

    expect((await api('change', action({ ...command(a), teamId: b.teamId }))).status).toBe(409)
    expect((await api('change', action({ ...command(a), teamId: other.id }))).status).toBe(409)
    expect((await api('change', action(command(a), 0, loginCode))).status).toBe(403)
    const shared = await enroll('shared@example.invalid')

    expect(await addUserToTeam(shared.teamId, b.userId)).toBe(true)
    expect((await readApplications()).rows.find((r) => r.email === shared.email)?.status).toBe(
      'review',
    )
    expect((await api('change', action(command(shared)))).status).toBe(409)
    expect(await accounts.findOne({ _id: shared.teamId })).toBeNull()
    const budget = installBudget()

    try {
      budget.setLimit(1)
      expect((await api('change', action(command(a)))).status).toBe(403)
      expect(await accounts.findOne({ _id: a.teamId })).toBeNull()
    } finally {
      budget.restore()
    }

    for (const founder of [a, b]) {
      const { userId, teamId, email } = founder
      const key = randomUUID()
      const request = action(command(founder))
      const first = await api('change', request, cookie, key)

      expect(first.status).toBe(200)
      expect(await (await api('change', request, cookie, key)).json()).toEqual(await first.json())
      expect((await api('change', action(command(founder), 1))).status).toBe(409)
      const summary = await cloudSummary({ teamId, userId })
      const { start, end } = summary.period!

      expect(summary).toMatchObject({
        seat: 'active',
        trial: 'granted',
        computer: null,
        actions: { checkout: false },
      })
      expect(Date.parse(end) - Date.parse(start)).toBe(30 * 86_400_000)
      expect(summary.meters.find((m) => m.unit === 'ai_nano_usd')?.available).toBe(150 * CREDIT)
      expect(summary.meters.find((m) => m.unit === 'computer_seconds')?.available).toBe(60 * 3600)
      expect((await readApplications()).rows.find((r) => r.email === email)).toMatchObject({
        status: 'active',
        period: { start, end },
      })
      expect(await periods.countDocuments({ teamId })).toBe(1)
      expect(await allocations.countDocuments({ teamId })).toBe(0)
      if (founder === a)
        expect((await cloudSummary({ userId: b.userId, teamId: b.teamId })).period).toBeNull()
    }
    await read()
    expect((await readApplications()).funnel).toEqual({
      ...baseline,
      joined: baseline.joined + 3,
      invited: baseline.invited + 3,
      verified: baseline.verified + 3,
      workspaces: baseline.workspaces + 3,
      trials: baseline.trials + 2,
    })
    const { teamId, userId } = a
    const period = await periods.findOne({ teamId })

    await expect(cloudUsage({ userId: b.userId, teamId }, period!._id)).rejects.toMatchObject({
      code: 'not_found',
    })
    setSystemTime(period!.end)
    const expired = await cloudSummary({ teamId, userId })

    expect(expired.seat).toBe('expired')
    expect(expired.meters.every((m) => !m.available)).toBe(true)
    expect(expired.actions.provision).toBe(false)
    expect(expired.actions.managedAI).toBe(false)
    await signIn()
    expect((await readApplications()).rows.find((r) => r.email === a.email)?.status).toBe('expired')
    expect((await api('change', action(command(a), 1))).status).toBe(409)
    expect(await periods.countDocuments({ teamId })).toBe(1)
  },
  30_000,
)

integration(
  'Private waitlist • anonymous conversion and signup cohorts span all pages',
  async () => {
    const day = 86_400_000

    setSystemTime(new Date(Date.now() + 31 * day))
    await signIn()
    const since = (days: number) => new Date(Date.now() - days * day)
    const visitor = randomUUID()

    await recordVisit(visitor)
    await recordVisit(visitor, true)
    await recordVisit(visitor)
    await recordVisit(randomUUID())
    const stored = await visitors().findOne({ lastSignupAt: { $exists: true } })

    expect(stored).toEqual({
      _id: expect.stringMatching(/^[0-9a-f]{64}$/),
      lastSeenAt: expect.any(Date),
      lastSignupAt: expect.any(Date),
    })
    await waitlist().insertMany(
      Array.from({ length: 53 }, (_, i) => ({
        _id: `cohort${String(i)}@example.invalid`,
        useCase: privateContent,
        createdAt: since([8, 16][i] ?? 1),
        ...(i === 2 && { firstInviteSentAt: since(0) }),
      })),
    )
    for (const [days, joined] of [
      [7, 51],
      [14, 52],
      [30, 53],
    ] as const) {
      const request = { days, waitlist: { after: 'cohort9@example.invalid' } }
      const response = (await (await api('dashboard', request)).json()) as Dashboard

      expect(response.waitlist!.funnel).toEqual({
        visitors: 2,
        convertedVisitors: 1,
        joined,
        invited: 1,
        verified: 0,
        workspaces: 0,
        trials: 0,
      })
    }
  },
)

integration('Owner allowance • top-ups are additive, scoped, budgeted and retry-safe', async () => {
  const member = await fund(await customer(), 150)
  const { teamId, userId } = member
  const original = (await cloudSummary({ teamId, userId })).period!
  const cmd = {
    action: 'adjust_allowance' as const,
    teamId,
    userId,
    periodId: original.id,
    accountRevision: 2,
    credits: 25,
    seconds: 7200,
    unlimitedAI: false,
    unlimitedComputer: false,
  }
  const budget = installBudget()

  try {
    const before = await project()

    budget.setLimit(Math.ceil(before / CREDIT) + 1)
    expect((await api('change', action(cmd))).status).toBe(403)
    budget.setLimit(90000)
    expect((await api('change', action({ ...cmd, periodId: randomUUID() }))).status).toBe(409)
    expect((await api('change', action({ ...cmd, userId: member.contactId }))).status).toBe(409)
    expect((await api('change', action({ ...cmd, unlimitedAI: true }))).status).toBe(400)
    expect((await api('change', action({ ...cmd, userId: owner }))).status).toBe(403)
    expect((await api('change', action({ ...cmd, credits: 151 }))).status).toBe(403)
    const request = action(cmd)
    const key = randomUUID()

    const response = await api('change', request, cookie, key)

    expect(response.status).toBe(200)
    expect(await (await api('change', request, cookie, key)).json()).toEqual(await response.json())
    expect((await api('change', request)).status).toBe(409)
    const next = await cloudSummary({ teamId, userId })

    expect(next.period).toEqual(original)
    expect(next.meters.find((m) => m.unit === 'ai_nano_usd')?.available).toBe(175 * CREDIT)
    expect(next.meters.find((m) => m.unit === 'computer_seconds')?.available).toBe(10800)
    expect(await project()).toBe(before + 25 * CREDIT)
    expect(
      (await read({ teamId })).audit.some((r) => r.action === cmd.action && r.subject === userId),
    ).toBe(true)
    const limits = { action: 'limits' as const, teamId, credits: 20, seconds: 900 }

    expect((await api('change', action(limits, 1))).status).toBe(200)
    expect((await api('change', action(cmd, 2))).status).toBe(409)
    expect((await read({ teamId })).detail?.controls.limits.custom).toBe(true)
    expect((await api('change', action({ action: 'reset_limits', teamId }, 2))).status).toBe(200)
    expect((await read({ teamId })).detail?.controls.limits.custom).toBe(false)
    expect((await api('change', action(cmd, 3))).status).toBe(200)
    const history = (await read({ teamId, lookup: userId })).detail!.allowanceHistory

    expect(history.map((r) => r.action)).toEqual(['adjust_allowance', 'adjust_allowance'])
    expect((await read({ teamId, lookup: member.contactId })).detail!.allowanceHistory).toEqual([])
    expect(
      (await read({ teamId })).detail?.balances.find((b) => b.unit === 'ai_nano_usd')?.available,
    ).toBe(200 * CREDIT)
  } finally {
    budget.restore()
  }
  async function project() {
    return (await read({ teamId })).budget.ai.committed
  }
})

integration(
  'Owner allowance • unlimited meters fund actual holds and return to finite balances',
  async () => {
    const member = await customer()
    const { teamId, userId } = member
    const issue = {
      ...grant(member),
      credits: 0,
      seconds: 0,
      unlimitedAI: true,
      unlimitedComputer: true,
      days: 2,
    }

    expect((await api('change', action(issue))).status).toBe(200)
    const summary = await cloudSummary({ teamId, userId })

    expect(summary.meters.every((m) => m.unlimited && m.available === 0)).toBe(true)
    expect(summary.capabilities).toMatchObject({ aiFunded: true, computerFunded: true })

    const { start, machine, finishPause } = await computer(member)
    const lease = await start()
    const budget = installBudget()
    const params = { inputLimit: 4000, outputLimit: 5000 }

    try {
      budget.setLimit(1)
      await expect(reserveCall(lease, 'one', 'a', params)).rejects.toThrow('budget')
      budget.setLimit(90000)
      const initial = (await read({ teamId })).budget.ai.committed
      const hold = await reserveCall(lease, 'one', 'a', params)

      expect((await read({ teamId })).budget.ai.committed).toBe(initial + hold.amount)
      const claim = { ...lease, holdId: hold._id }

      expect(await dispatchCall(claim)).toBe(true)
      const adjust = {
        action: 'adjust_allowance' as const,
        teamId,
        userId,
        accountRevision: 2,
        periodId: summary.period!.id,
        credits: 0,
        seconds: 0,
        unlimitedAI: false,
        unlimitedComputer: true,
      }

      expect((await api('change', action(adjust, 1))).status).toBe(200)
      await settleCall(claim, { reference: randomUUID(), actual: 9000, tokens: 30, at: new Date() })
      expect((await read({ teamId })).budget.ai.committed).toBe(initial + 9000)
      await expect(reserveCall(lease, 'two', 'b', params)).rejects.toThrow('No remaining AI')
      await finishRun(lease)
      await requestPause({ teamId, userId }, machine._id, machine.generation)
      await finishPause()
      const changed = await cloudSummary({ teamId, userId })

      expect(changed.capabilities).toMatchObject({ aiFunded: false, computerFunded: true })
      expect(changed.meters.find((m) => m.unit === 'ai_nano_usd')).toMatchObject({
        spent: 9000,
        unlimitedSpent: 9000,
        threshold: null,
        held: 0,
        available: 0,
      })
      expect(
        (
          await api(
            'change',
            action({ ...adjust, credits: 5, seconds: 1200, unlimitedComputer: false }, 2),
          )
        ).status,
      ).toBe(200)
      const { balances, postings } = (await read({ teamId })).detail!
      const ai = balances.find((m) => m.unit === 'ai_nano_usd')!

      expect(ai).toMatchObject({
        included: 5 * CREDIT,
        available: 5 * CREDIT,
        unlimitedSpent: 9000,
      })
      expect(balances.find((m) => m.unit === 'computer_seconds')?.available).toBe(1200)
      const debit = postings.find((j) => j.kind === 'debit' && j.bucketId === ai.id)!
      const reverse = {
        action: 'reverse' as const,
        teamId,
        debitId: debit.id,
        bucketRevision: ai.revision,
        amount: 9000,
      }

      expect(debit.sponsored).toBe(true)
      expect((await api('change', action(reverse, 3))).status).toBe(200)
      expect((await read({ teamId })).detail!.balances.find((b) => b.id === ai.id)).toMatchObject({
        available: 5 * CREDIT,
        unlimitedSpent: 0,
        used: 0,
      })
      expect((await read({ teamId })).budget.ai.committed).toBe(initial + 9000 + 5 * CREDIT)
      for (const balance of balances) expect((await verifyBalance(balance.id)).matches).toBe(true)
    } finally {
      budget.restore()
    }
  },
)

integration(
  'Owner lists • search and stage counts cover every page without mixing memberships',
  async () => {
    const sample = await fund(await customer(), 12)
    const other = await customer(sample.userId)
    const search = `${sample.userId}@example.invalid`
    const { directory } = await read({ directory: { search } })

    expect(directory?.counts).toEqual({ all: 2, funded: 1, unfunded: 1, no_team: 0 })
    const funded = directory?.rows.find((r) => r.teamId === sample.teamId)

    expect(funded?.balances.find((b) => b.unit === 'ai_nano_usd')?.available).toBe(12 * CREDIT)
    expect(directory?.rows.find((r) => r.teamId === other.teamId)?.balances).toEqual([])
    expect(
      (await read({ directory: { search: sample.userId, stage: 'unfunded' } })).directory?.rows,
    ).toHaveLength(1)
    expect((await api('dashboard', { directory: {}, teamId: sample.teamId })).status).toBe(400)
    expect((await api('dashboard', { directory: { search: 'example' } })).status).toBe(400)
    await waitlist().insertMany([
      { _id: search, createdAt: new Date() },
      ...Array.from({ length: 25 }, (_, i) => ({
        _id: `queue+${String(i)}@example.invalid`,
        createdAt: new Date(Date.now() - i * 1000),
      })),
    ])
    const list = async (query: NonNullable<Query['waitlist']>) => {
      const response = await api('dashboard', { waitlist: { order: 'oldest', ...query } })

      expect(response.status).toBe(200)

      return ((await response.json()) as Dashboard).waitlist!
    }
    const q = { search: 'QUEUE+', stage: 'pending' as const }
    const first = await list(q)

    expect(first.counts).toEqual({ all: 25, pending: 25, joined: 0, invited: 0, closed: 0 })
    expect(first.rows[0]?.email).toBe('queue+24@example.invalid')
    const second = await list({ ...q, page: 2 })

    expect(second.rows).toHaveLength(5)
    expect(second.rows.at(-1)?.email).toBe('queue+0@example.invalid')
    expect((await list({ search })).counts.joined).toBe(1)
    expect((await list({ search: 'queue+0', page: 2 })).page).toBe(1)
    expect((await list({ search: '$' })).counts.all).toBe(0)
    const { global } = await read()

    expect(
      (
        await api(
          'change',
          action({ action: 'invite', email: 'queue+0@example.invalid' }, global.revision),
        )
      ).status,
    ).toBe(200)
    const invited = await list({ ...q, stage: 'invited' })

    expect(invited.counts.pending).toBe(24)
    expect(invited.rows[0]?.invited).toBeDefined()
  },
)
