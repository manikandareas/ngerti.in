import { randomUUID } from 'node:crypto'

import { beforeAll, afterAll, expect, test } from 'bun:test'

import { cloudStore } from '@/lib/billing/records'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { closeDb } from '@/lib/db'
import { checkLedger, recoverCloud } from '@/lib/metering/recovery'

import { isolated } from './fixture.test-support'
import { fixture, retry } from './lifecycle.test-support'
import { pauseComputer } from './operations'
import { confirmRestoredDisk, restoreStoppedDisk } from './restore-disk'
import { operations } from './store'
import { opaque } from './supplier'
import { refreshUsage } from './usage'

const integration = test.skipIf(!isolated)

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (isolated) await closeDb()
})

integration(
  'V8: restore only a stopped, synced disk from the exact private checkpoint',
  async () => {
    const { fleet, start, current, step, actions, snapshots, cleanup } = await fixture()
    const { api, profile } = fleet

    await start()
    await step(3)
    const row = await current()

    if (!row?.machineId) throw new Error('Missing ready machine')
    const machineId = row.machineId
    const live = await api.read(machineId)
    const target = {
      machineId,
      workspace: profile.workspace,
      templateDigest: profile.templateDigest,
      snapshotId: 'personal-checkpoint',
      snapshotSeq: 1,
      spec: live.spec,
      allocation: opaque(row),
      tag: 'allocation' as const,
    }

    await expect(restoreStoppedDisk(api, target, randomUUID())).rejects.toThrow()
    await api.act(machineId, 'stop', randomUUID())
    snapshots.push({
      id: target.snapshotId,
      name: 'private',
      orgId: profile.workspace,
      status: 'ready',
      sourceMachineId: machineId,
      sourceSnapshotSeq: 1,
      dataSizeBytes: 20 * 1024 ** 3,
      template: { digest: profile.templateDigest },
    })
    for (const patch of [
      { allocation: 'other' },
      { snapshotSeq: 2 },
      { snapshotId: profile.snapshot },
      { workspace: 'other' },
      { machineId: 'absent' },
      { templateDigest: 'older' },
    ]) {
      await expect(restoreStoppedDisk(api, { ...target, ...patch }, randomUUID())).rejects.toThrow()
    }
    expect(actions.includes('restore')).toBe(false)
    const intent = await restoreStoppedDisk(api, target, randomUUID())

    await expect(confirmRestoredDisk(api, target, 'wrong-operation')).rejects.toThrow()
    const disk = await confirmRestoredDisk(api, target, intent.id)

    expect(disk.state).toBe('stopped')
    expect(disk.storage.synced).toBe(true)
    expect(actions.filter((a) => a === 'restore')).toHaveLength(1)
    expect(actions.includes('resume')).toBe(false)
    await cleanup()
    await checkLedger()
  },
)

integration(
  'V14: a restart after an unconfirmed order reconciles its identity and never replaces it',
  async () => {
    const { flags, member, step, current, start, cleanup, actions } = await fixture()

    flags.loseOrder = true
    const op = await start()

    await step()
    await recoverCloud(true)
    await retry(member)
    await step(5)
    const row = await current()

    expect(row?.state).toBe('paused')
    expect(actions.filter((a) => a === 'create')).toHaveLength(1)
    expect(actions.includes('join')).toBe(false)
    expect((await operations().findOne({ _id: op.id }))?.state).toBe('failed')
    expect((await cloudStore().intervals.findOne(member))?.customerSeconds).toBe(0)
    await cleanup()
    await checkLedger()
  },
)

integration(
  'V11/V14: concurrent workers, lost stop response and supplier costs cannot duplicate charges',
  async () => {
    const { member, fleet, flags, start, step, current, actions, cleanup } = await fixture()

    await start()
    await Promise.all([step(), step(), step()])
    await step(3)
    const live = await current()

    if (!live?.machineId) throw new Error('Missing machine')
    expect(live.state).toBe('ready')
    expect(actions.filter((a) => a === 'create')).toHaveLength(1)
    expect(actions.filter((a) => a === 'join')).toHaveLength(1)
    await pauseComputer(member, randomUUID(), live._id, live.generation)
    flags.losePause = true
    await step()
    await recoverCloud(true)
    await retry(member)
    await step(3)
    expect(actions.filter((a) => a === 'suspend')).toHaveLength(1)
    expect((await current())?.state).toBe('paused')
    const { journal, intervals } = cloudStore()
    const count = await journal.countDocuments(member)
    const settled = await intervals.findOne({ ...member, open: false })

    expect(settled).toBeTruthy()
    await refreshUsage(fleet)
    await refreshUsage(fleet)
    expect((await current())?.supplierUsage).toMatchObject({
      runningSeconds: 3,
      vcpuSeconds: 6,
      egressBytes: 100,
      diskUSD: 0.00001,
    })
    expect(await intervals.findOne(member)).toEqual(settled)
    expect(await journal.countDocuments(member)).toBe(count)
    await cleanup()
    await checkLedger()
  },
)
