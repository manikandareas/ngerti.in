import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { adminStore } from '@/lib/cloud-admin/store'
import { closeDb } from '@/lib/db'
import { cloudSummary } from '@/lib/entitlements/summary'
import { checkLedger } from '@/lib/metering/recovery'

import { acceptStart } from './admission'
import { deletePrivateComputer } from './exit/deletion'
import { account, client, isolated, simulatedFleet } from './fixture.test-support'
import { pauseComputer, readOperation, updateOperation } from './operations'
import { maintainRetention } from './retention'
import { operations } from './store'
import { computerOrigins, order, qualified } from './supplier'
import { stepFleet } from './worker'

import type { Member } from '@/lib/billing/records'

const integration = test.skipIf(!isolated)

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (isolated) await closeDb()
})

async function fixture() {
  const { member, managedOffer, contactId } = await account()
  const simulator = simulatedFleet()
  const { fleet } = simulator
  const current = () => cloudStore().allocations.findOne({ ...member, live: true })
  const step = async (count = 1) => {
    for (let n = 0; n < count; n++) await stepFleet(fleet)
  }
  const start = async () => {
    const old = await current()
    const input = {
      source: 'manual' as const,
      revision: managedOffer.revision,
      ...(old ? { allocationId: old._id, generation: old.generation } : {}),
    }

    return acceptStart(member, randomUUID(), input, input)
  }
  const cleanup = async () => {
    const row = await current()

    if (!row) return
    await deletePrivateComputer(member, randomUUID(), {
      computerId: row._id,
      generation: row.generation,
    })
    await step(2)
    await maintainRetention()
    await step(2)
    expect(await current()).toBeNull()
  }

  return { ...simulator, start, step, current, cleanup, member, contactId }
}

async function retry(member: Member) {
  await cloudStore().events.updateMany(
    { ...member, state: 'pending' },
    { $set: { nextAt: new Date() } },
  )
}

integration(
  'V11: low or stale prepaid credit blocks ordering and waking but never cleanup',
  async () => {
    const { fleet, start, current, step, actions, cleanup, member } = await fixture()
    const original = config.cloud.budget
    const fresh = await fleet.api.prepaidUsage(fleet.profile.workspace)

    config.cloud.budget = {
      start: fresh.periodStart,
      end: fresh.periodEnd,
      computerUsageCents: 499,
      computerCents: 2600,
      computerReserveCents: 25,
      aiCents: 90000,
      aiReserveCents: 20,
    }
    try {
      for (const change of [
        { creditRemainingUSD: 0.25 },
        { costUSD: 4.74 },
        { starts: { nextStartUSD: 0.05 } },
        { overageUSD: 0.01 },
        { ratedUntil: fresh.periodStart },
      ]) {
        fleet.api.prepaidUsage = () => Promise.resolve({ ...fresh, ...change })
        await start()
        await step()
        expect(await current()).toBeNull()
      }
      expect(actions).toEqual([])
      fleet.api.prepaidUsage = () => Promise.resolve(fresh)
      await start()
      await step(3)
      const live = await current()

      if (!live?.machineId) throw new Error('Expected one funded machine')
      fleet.api.prepaidUsage = () => Promise.reject(new Error('Usage unavailable'))
      await pauseComputer(member, randomUUID(), live._id, live.generation)
      await step(2)
      await start()
      await step()
      expect((await current())?.state).toBe('paused')
      expect(actions.filter((a) => ['create', 'resume', 'start'].includes(a))).toEqual(['create'])
      await cleanup()
      await checkLedger()
    } finally {
      config.cloud.budget = original
    }
  },
)

integration('V5/V6: allow exactly the app and isolated report upload domains', async () => {
  const { fleet, start, current, step, machines, cleanup } = await fixture()
  const base = 'https://backend.invalid'
  const plaintext = new URL('https://files.invalid')

  plaintext.protocol = 'http:'

  expect(computerOrigins(base, 'https://files.invalid').domains).toEqual(fleet.domains)
  for (const url of [
    base,
    undefined,
    'https://*.invalid',
    plaintext.origin,
    'https://files.invalid/extra',
    'https://127.0.0.1',
  ])
    expect(() => computerOrigins(base, url)).toThrow()
  await start()
  await step(3)
  const row = await current()
  const vm = row?.machineId && machines.get(row.machineId)

  if (!row || !vm) throw new Error('No fixture machine')
  const allowed = [...fleet.domains]

  expect(order(fleet, row, 5).networkPolicy.allowDomains).toEqual(allowed)
  const check = (allowDomains: string[]) =>
    qualified(fleet, row, { ...vm, networkPolicy: { outbound: 'restricted', allowDomains } })

  expect(check(allowed.toReversed())).toBe(true)
  expect(check(['backend.invalid'])).toBe(false)
  expect(check(['backend.invalid', 'backend.invalid'])).toBe(false)
  expect(check([...allowed, 'other.invalid'])).toBe(false)
  expect(qualified(fleet, row, { ...vm, vault: true })).toBe(false)
  expect(qualified(fleet, row, { ...vm, vault: undefined })).toBe(false)
  await cleanup()
})

integration(
  'V12: ambiguous supplier access blocks orders and resumes but permits cleanup',
  async () => {
    const { fleet, start, current, step, actions, cleanup, member } = await fixture()
    const dedicated = fleet.api.workspaces
    const orgs = await dedicated()
    const multiple = () => Promise.resolve([...orgs, { ...orgs[0]!, id: 'another' }])

    fleet.api.workspaces = multiple
    await start()
    await step()
    expect(actions).toEqual([])
    expect(await current()).toBeNull()
    fleet.api.workspaces = dedicated
    await start()
    await step(3)
    const live = await current()

    if (!live?.machineId) throw new Error('Missing machine')
    fleet.api.workspaces = multiple
    await pauseComputer(member, randomUUID(), live._id, live.generation)
    await step(2)
    expect((await current())?.state).toBe('paused')
    await start()
    await step()
    expect((await current())?.state).toBe('paused')
    expect(actions.filter((a) => a === 'create' || a === 'resume' || a === 'start')).toEqual([
      'create',
    ])
    await cleanup()
    await checkLedger()
  },
)

integration(
  'V6/V10: workspace facade owns start, progress, one-shot ready email and explicit pause',
  async () => {
    const { member, contactId, current, step, actions, cleanup } = await fixture()
    const caller = await client(member.userId, member.teamId)
    const teammate = await client(contactId, member.teamId)
    const input = { source: 'manual', revision: 2 }
    const key = randomUUID()
    const start = await caller('starts', input, key)

    expect(start.status).toBe(202)
    const receipt = (await start.json()) as { id: string }

    expect(await (await caller('starts', input, key)).json()).toEqual(receipt)
    const path = `operations/${receipt.id}`

    expect((await teammate(path)).status).toBe(404)
    expect((await caller(`${path}/notify`, {})).status).toBe(202)
    await step()
    expect((await readOperation(member, receipt.id)).state).toBe('connecting')
    await step(2)
    const row = await current()

    if (!row) throw new Error('Missing Computer')
    expect(row.state).toBe('ready')
    expect(row.idleUntil?.getTime()).toBeGreaterThan(Date.now() + 890_000)
    expect(actions.filter((a) => a === 'create')).toHaveLength(1)
    expect(await adminStore().notifications.countDocuments({ ...member, topic: 'ready' })).toBe(1)
    expect((await readOperation(member, receipt.id)).state).toBe('completed')
    const pause = `computers/${row._id}/pause`

    expect((await teammate(pause, { generation: row.generation, confirm: true })).status).toBe(404)
    expect((await caller(pause, { generation: row.generation + 1, confirm: true })).status).toBe(
      404,
    )
    expect((await caller(pause, { generation: row.generation, confirm: true })).status).toBe(202)
    await step(2)
    expect((await current())?.state).toBe('paused')
    const previous = actions.length

    await cloudSummary(member)
    await caller(path)
    expect(actions).toHaveLength(previous)
    expect((await current())?.supplierUsage?.vcpuSeconds).toBe(6)
    expect((await cloudSummary(member)).computer?.runtimeId).toBeTruthy()
    await cleanup()
    await checkLedger()
  },
)

integration(
  'V10/V12: idle cutoff, preserved disk, old generation and separate snapshot deletion',
  async () => {
    const { member, current, step, start, snapshots, machines, flags, actions } = await fixture()

    await start()
    await step(3)
    const first = await current()

    if (!first?.machineId) throw new Error('Expected machine')
    const remote = machines.get(first.machineId)

    if (!remote) throw new Error('Missing supplier machine')
    // A successful pause can precede the upload of the latest disk changes.
    remote.storage.synced = false
    const past = new Date(Date.now() - 10_000)

    await cloudStore().allocations.updateOne({ _id: first._id }, { $set: { idleUntil: past } })
    await step(2)
    expect((await current())?.state).toBe('paused')
    const closed = await cloudStore().intervals.findOne({ ...member, open: false })

    expect(closed?.cutoff).toEqual(past)
    expect(closed?.customerSeconds).toBe(0)
    await start()
    await step(3)
    const second = await current()

    if (!second) throw new Error('Expected resumed machine')
    expect(second.generation).toBeGreaterThan(first.generation)
    expect(second.state).toBe('ready')
    expect(second.machineId).toBe(first.machineId)
    expect(actions.filter((action) => action === 'create')).toHaveLength(1)
    expect(second.diskId).toBe(first.diskId)
    expect(second.deviceId).toBe(first.deviceId)
    await expect(pauseComputer(member, randomUUID(), first._id, first.generation)).rejects.toThrow()
    snapshots.push({
      id: 'private',
      name: 'private',
      orgId: 'fixture',
      sourceMachineId: first.machineId,
      status: 'ready',
    })
    await deletePrivateComputer(member, randomUUID(), {
      computerId: second._id,
      generation: second.generation,
    })
    await step(2)
    await maintainRetention()
    flags.failSnapshot = true
    await step(2)
    expect(machines.size).toBe(0)
    expect((await current())?.state).toBe('cleanup_pending')
    await expect(start()).rejects.toThrow()
    flags.failSnapshot = false
    await retry(member)
    await step()
    expect(await current()).toBeNull()
    expect(snapshots.map((s) => s.name)).toEqual(['base'])
    expect(actions.filter((action) => action === 'delete')).toHaveLength(1)
    await checkLedger()
  },
)

integration(
  'V11/V12: lost create reply, cancellation, containment, no replacement and no customer time',
  async () => {
    const { start, step, flags, member, actions, current, cleanup } = await fixture()

    flags.loseOrder = true
    const op = await start()

    await step()
    await updateOperation(member, randomUUID(), op.id, 'cancel')
    await retry(member)
    await step(3)
    expect(actions.filter((action) => action === 'create')).toHaveLength(1)
    expect(actions.includes('join')).toBe(false)
    expect((await current())?.state).toBe('paused')
    expect((await cloudStore().intervals.findOne(member))?.customerSeconds).toBe(0)
    await cleanup()
    await checkLedger()
  },
)

integration(
  'V10: a refused size never orders; a returned spec mismatch is contained and removed',
  async () => {
    const { start, step, flags, actions, current, member } = await fixture()

    flags.free = true
    await start()
    await step()
    expect(actions).toEqual([])
    expect(await current()).toBeNull()
    flags.free = false
    flags.wrongSize = true
    await start()
    await step(4)
    expect(actions.includes('join')).toBe(false)
    await maintainRetention()
    await step(2)
    expect(await current()).toBeNull()
    expect(await operations().countDocuments({ ...member, state: 'failed' })).toBe(2)
    await checkLedger()
  },
)
