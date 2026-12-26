import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { flushDirectoryWrites } from '@/lib/agent/directory'
import { cloudStore } from '@/lib/billing/records'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { closeDb } from '@/lib/db'
import { FLEET_LIMIT } from '@/lib/metering/allocations'
import { checkLedger } from '@/lib/metering/recovery'

import { deletePrivateComputer } from './exit/deletion'
import { account, client, isolated, simulatedFleet } from './fixture.test-support'
import { maintainRetention } from './retention'
import { stepFleet } from './worker'

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (!isolated) return
  await flushDirectoryWrites(5000)
  await closeDb()
})

async function customer() {
  const { member, managedOffer } = await account()
  const call = await client(member.userId, member.teamId)
  const start = async () => {
    const response = await call('starts', { source: 'manual', revision: managedOffer.revision })

    if (response.status === 503) {
      expect(await response.json()).toMatchObject({ error: { code: 'cloud_capacity_unavailable' } })

      return null
    }
    expect(response.status).toBe(202)
    const { id } = (await response.json()) as { id: string }

    return { call, member, id }
  }

  return { start }
}

test.skipIf(!isolated)(
  'V18: the fleet ceiling holds across teams, a double burst and concurrent cancellations',
  async () => {
    const { fleet, machines, actions } = simulatedFleet()
    const { allocations, intervals, holds, journal, fleet: capacity } = cloudStore()
    const customers = await Promise.all(Array.from({ length: 2 * FLEET_LIMIT }, customer))
    const step = async (count: number) => {
      for (let i = 0; i < count; i++) await stepFleet(fleet)
    }
    const claimed = async () => (await capacity.findOne({ _id: 'personal' }))?.claimed

    // Run the full ceiling through the same worker and supplier inventory.
    const first = await Promise.all(customers.slice(0, FLEET_LIMIT).map((c) => c.start()))

    expect(first).not.toContain(null)
    await step(3)
    expect(machines.size).toBe(FLEET_LIMIT)
    const ready = await allocations.find({ live: true, state: 'ready' }).toArray()

    expect(new Set(ready.map((row) => row.teamId)).size).toBe(FLEET_LIMIT)
    await Promise.all(
      ready.map(({ teamId, userId, _id, generation }) =>
        deletePrivateComputer({ teamId, userId }, randomUUID(), { computerId: _id, generation }),
      ),
    )
    await step(2)
    await maintainRetention()
    await step(2)
    expect(machines.size).toBe(0)
    expect(await claimed()).toBe(0)

    // Race all teams for the released slots, then cancel before supplier dispatch.
    const burst = await Promise.all(customers.map((c) => c.start()))
    const admitted = burst.filter((r) => r !== null)

    expect(admitted).toHaveLength(FLEET_LIMIT)
    expect(await claimed()).toBe(FLEET_LIMIT)
    expect(await intervals.countDocuments({ open: true })).toBe(FLEET_LIMIT)
    expect(await holds.countDocuments({ state: 'reserved' })).toBe(FLEET_LIMIT)
    const debits = await journal.countDocuments({ kind: 'debit' })
    const [own, other] = admitted

    if (!own || !other) throw new Error('Expected distinct teams')
    expect((await other.call(`operations/${own.id}`)).status).toBe(404)
    const [summary, history, ...canceled] = await Promise.all([
      own.call('summary'),
      own.call(`operations/${own.id}`),
      ...admitted.map(({ call, id }) => call(`operations/${id}/cancel`, {})),
    ])

    expect(summary.status).toBe(200)
    expect(await summary.json()).toMatchObject({ payer: own.member.teamId })
    expect(await history.json()).toMatchObject({ id: own.id })
    expect(canceled.map((response) => response.status)).toEqual(Array(FLEET_LIMIT).fill(202))
    await step(1)
    expect(actions.filter((a) => a === 'create')).toHaveLength(FLEET_LIMIT)
    expect(await claimed()).toBe(0)
    expect(await allocations.countDocuments({ live: true })).toBe(0)
    expect(await intervals.countDocuments({ open: true })).toBe(0)
    expect(await holds.countDocuments({ state: 'reserved' })).toBe(0)
    expect(await journal.countDocuments({ kind: 'debit' })).toBe(debits)
    await checkLedger()
  },
  120_000,
)
