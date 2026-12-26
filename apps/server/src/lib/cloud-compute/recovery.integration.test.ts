import { randomUUID } from 'node:crypto'

import { beforeAll, afterAll, expect, setSystemTime, test } from 'bun:test'

import { config } from '@/config'
import { grantPersonal } from '@/lib/billing/grants'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { machineAction } from '@/lib/cloud-admin/containment'
import { input, startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { projectUsage } from '@/lib/cloud-admin/fleet-project'
import { closeDb } from '@/lib/db'
import { checkLedger, recoverCloud } from '@/lib/metering/recovery'

import { isolated } from './fixture.test-support'
import { fixture, retry } from './lifecycle.test-support'
import { pauseComputer } from './operations'
import { confirmRestoredDisk, restoreStoppedDisk } from './restore-disk'
import { recordRestoredComputer } from './restored-computer'
import { operations } from './store'
import { opaque, order, qualified } from './supplier'
import { refreshUsage } from './usage'

const integration = test.skipIf(!isolated)

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (isolated) await closeDb()
})

integration(
  'V8: restore a stopped private disk and resume only after reconciliation in a fresh generation',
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
    const scope = { teamId: row.teamId, allocationId: row._id, generation: row.generation }

    await cloudTransaction((tx) => machineAction(tx, { action: 'quarantine', ...scope }))
    await step(2)
    expect((await current())?.state).toBe('paused')
    expect(actions.includes('revoke')).toBe(true)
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
    expect(qualified(fleet, row, disk)).toBe(false)
    const receipt = {
      ...scope,
      snapshotId: target.snapshotId,
      snapshotSeq: target.snapshotSeq,
      operationId: intent.id,
      reference: 'OPS-4008',
    }
    const { stopped, provisioning, managedAI } = config.cloud

    await expect(recordRestoredComputer(fleet, receipt)).rejects.toThrow('gates closed')
    Object.assign(config.cloud, { stopped: true, provisioning: false, managedAI: false })
    try {
      for (const patch of [
        { generation: row.generation + 1 },
        { teamId: '1'.repeat(24) },
        { operationId: 'absent' },
        { snapshotSeq: 2 },
        { snapshotId: profile.snapshot },
      ])
        await expect(recordRestoredComputer(fleet, { ...receipt, ...patch })).rejects.toThrow()
      expect((await current())?.restoredDisk).toBeUndefined()
      const proof = await recordRestoredComputer(fleet, receipt)

      expect(await recordRestoredComputer(fleet, receipt)).toEqual(proof)
      expect(await cloudStore().audit.countDocuments({ action: 'confirm_disk_restore' })).toBe(1)
    } finally {
      Object.assign(config.cloud, { stopped, provisioning, managedAI })
    }
    expect((await current())?.quarantinedAt).toBeDefined()
    expect((await current())?.issue).toBe('restored_state')
    await expect(start()).rejects.toThrow()
    await cloudTransaction((tx) =>
      machineAction(tx, { action: 'release', ...scope, reconciled: true }),
    )
    await step()
    expect((await current())?.state).toBe('paused')
    expect((await current())?.issue).toBeUndefined()
    expect(await cloudStore().intervals.countDocuments({ allocationId: row._id })).toBe(1)
    expect(actions.filter((a) => a === 'restore')).toHaveLength(1)
    expect(actions.some((a) => a === 'start' || a === 'resume')).toBe(false)
    await start()
    await step(3)
    const resumed = await current()

    if (!resumed) throw new Error('Missing restored machine')
    expect(resumed).toMatchObject({
      _id: row._id,
      state: 'ready',
      machineId,
      diskId: row.diskId,
      generation: row.generation + 1,
      template: profile.snapshot,
      restoredDisk: { snapshotId: target.snapshotId, operationId: intent.id },
    })
    expect(resumed.supplierKey).not.toBe(row.supplierKey)
    expect(() => order(fleet, resumed, 5)).toThrow()
    expect(qualified(fleet, resumed, { ...disk, snapshot: { id: profile.snapshot } })).toBe(false)
    expect(actions.filter((a) => a === 'create')).toHaveLength(1)
    expect(actions.filter((a) => a === 'start')).toHaveLength(1)
    expect(actions.filter((a) => a === 'join')).toHaveLength(2)
    await cleanup()
    expect(snapshots.map((s) => s.id)).toEqual([profile.snapshot])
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
  'V10: a late stop across expiry never borrows from the next Computer grant',
  async () => {
    const { member, managedOffer, start, current, step, actions, cleanup } = await fixture()
    const { periods, intervals, buckets } = cloudStore()
    const original = await periods.findOne(member)

    if (!original) throw new Error('Expected a funded seat')
    const next = await grantPersonal(input(member.teamId), {
      beneficiary: member.userId,
      revision: managedOffer.revision,
      credits: 10,
      seconds: 1200,
      start: original.end,
      end: new Date(original.end.getTime() + 86400_000),
      sourceId: randomUUID(),
    })

    managedOffer.revision = next.revision
    try {
      setSystemTime(original.end.getTime() - 600_000)
      await start()
      await step(3)
      const ready = await current()

      if (ready?.state !== 'ready') throw new Error('Missing ready Computer')
      expect(ready.periodId).toBe(original._id)
      expect(ready.hardStop.getTime()).toBeLessThanOrEqual(original.end.getTime())
      setSystemTime(original.end.getTime() + 1000)
      await recoverCloud()
      await step(3)
      const closed = await intervals.findOne({ ...member, open: false })

      expect(closed?.customerSeconds).toBeGreaterThan(0)
      expect(closed?.customerSeconds).toBeLessThanOrEqual(600)
      expect(await buckets.findOne({ periodId: next.id, unit: 'computer_seconds' })).toMatchObject({
        included: 1200,
        held: 0,
        debited: 0,
        expired: 0,
      })
      expect((await current())?.state).toBe('paused')
      await start()
      await step(3)
      expect(await current()).toMatchObject({
        periodId: next.id,
        machineId: ready.machineId,
        generation: ready.generation + 1,
        state: 'ready',
      })
      expect(actions.filter((a) => a === 'create' || a === 'resume')).toEqual(['create', 'resume'])
      await cleanup()
      await checkLedger()
    } finally {
      setSystemTime()
    }
  },
)

integration(
  'V11: late supplier usage stays with the deleted Computer after a replacement starts',
  async () => {
    const { member, fleet, current, start, step, cleanup, actions } = await fixture()
    const { journal, allocations, intervals } = cloudStore()
    const usage = fleet.api.usage.bind(fleet.api)

    fleet.api.usage = () => Promise.resolve(undefined)
    await start()
    await step(3)
    const first = await current()

    if (!first?.machineId) throw new Error('Missing original machine')
    const history = () => allocations.findOne({ ...member, _id: first._id, state: 'deleted' })

    await cleanup()
    const deleted = await history()

    expect(deleted?.deleteReceipt).toBeTruthy()
    expect(deleted?.supplierUsage).toBeUndefined()
    await start()
    await step(3)
    const next = await current()

    expect(next?.state).toBe('ready')
    expect(next?.machineId).not.toBe(first.machineId)
    const settled = await intervals.findOne({ allocationId: first._id })
    const count = await journal.countDocuments(member)
    const before = [...actions]
    const late = await usage(first.machineId)

    if (!late) throw new Error('Missing usage fixture')
    const deletedAt = new Date(Date.now() - 3 * 86400_000)
    await allocations.updateOne({ _id: first._id }, { $set: { lastObservedAt: deletedAt } })
    let reads = 0
    fleet.api.usage = async (id) => {
      if (id !== first.machineId) return
      reads++
      return { ...late, deletedAt: deletedAt.toISOString() }
    }
    const prepaid = fleet.api.prepaidUsage
    fleet.api.prepaidUsage = async (workspace) => ({
      ...(await prepaid(workspace)),
      ratedUntil: new Date(deletedAt.getTime() - 1).toISOString(),
    })
    await refreshUsage(fleet)
    expect((await history())?.supplierUsage?.ratedUntil).toBeUndefined()
    fleet.api.prepaidUsage = prepaid
    await refreshUsage(fleet)
    await refreshUsage(fleet)
    expect(reads).toBe(2)
    const updated = await history()

    expect(updated?.deleteReceipt).toBe(deleted?.deleteReceipt)
    expect(projectUsage(updated?.supplierUsage)).toMatchObject({
      runningSeconds: 3,
      computeNanoUsd: 14_000,
      diskNanoUsd: 10_000,
    })
    expect((await current())?.supplierUsage).toBeUndefined()
    expect(await intervals.findOne({ allocationId: first._id })).toEqual(settled)
    expect(await journal.countDocuments(member)).toBe(count)
    expect(actions).toEqual(before)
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
