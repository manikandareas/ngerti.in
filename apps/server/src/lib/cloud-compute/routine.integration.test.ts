import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { guardCloudRoutine } from '@/lib/cloud-admin/routine'
import { adminStore } from '@/lib/cloud-admin/store'
import { closeDb } from '@/lib/db'
import { managedRuntime } from '@/lib/managed-ai/catalog'
import { managedSource } from '@/lib/managed-ai/connection'
import { startManagedTurn } from '@/lib/managed-ai/turn'
import { checkLedger } from '@/lib/metering/recovery'

import { pendingDispatch } from './dispatch'
import { isolated } from './fixture.test-support'
import { fixture } from './lifecycle.test-support'
import { pauseComputer } from './operations'
import { awaitRoutineComputer, queueManagedRoutine } from './routine'
import { operations, parked } from './store'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const integration = test.skipIf(!isolated)

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (isolated) await closeDb()
})

async function setup() {
  const f = await fixture()

  await f.start()
  await f.step(3)
  const row = await f.current()

  if (!row) throw new Error('Missing Computer')
  await pauseComputer(f.member, randomUUID(), row._id, row.generation)
  await f.step(2)
  expect((await f.current())?.state).toBe('paused')
  const now = new Date()
  const sessionId = randomUUID()
  const target = {
    ...f.member,
    sessionId,
    firstMessage: 'Report',
    title: 'Report',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    generalAccess: 'none' as const,
    runtimeId: managedRuntime(row),
    providerConnectionId: f.managedOffer.connectionId,
  }

  await agentConversations().insertOne(target)
  const streamId = randomUUID()
  const triggerId = new ObjectId()
  const trigger: AgentTrigger = {
    ...f.member,
    _id: triggerId,
    name: 'Daily totals',
    messageTemplate: 'Check the total.',
    enabled: true,
    createdAt: now,
    updatedAt: now,
    triggerType: 'heartbeat',
    targetSessionId: sessionId,
    heartbeatIntervalSeconds: 900,
    heartbeatRun: { streamId, scheduledFor: now, startedAt: now, manual: false, configRevision: 0 },
  }

  await agentTriggers().insertOne(trigger)
  const occurrence = {
    target,
    trigger,
    renderedText: 'Routine check.',
    heartbeatStream: streamId,
    fire: { id: triggerId.toHexString(), kind: 'scheduled' as const, fireId: streamId },
    metadata: systemSender('test', 'Report', '/'),
    messageId: randomUUID(),
  }
  const queue = () => queueManagedRoutine(occurrence)

  return { ...f, row, streamId, occurrence, triggerId, queue }
}

integration(
  'V10: a guarded heartbeat uses one wake, one matching stream and only an unattended tail',
  async () => {
    const { queue, member, occurrence, streamId, step, current, actions, cleanup } = await setup()

    await guardCloudRoutine(occurrence.trigger, occurrence.target)
    const receipt = await queue()

    if (!receipt) throw new Error('No heartbeat queued')
    await step(3)
    await pendingDispatch()
    await awaitRoutineComputer(occurrence, () => false)
    const provider = await managedSource(member.userId, member.teamId)

    if (!provider?.managed) throw new Error('Missing provider')
    const ctx = {
      sessionId: occurrence.target.sessionId,
      runtimeId: provider.managed.runtimeId,
      controller: new AbortController(),
      triggerId: occurrence.fire.id,
      messageId: occurrence.messageId,
      background: true,
    }

    await expect(
      startManagedTurn(provider, randomUUID(), 'https://backend.invalid', ctx),
    ).rejects.toThrow()
    const lease = await startManagedTurn(provider, streamId, 'https://backend.invalid', ctx)

    expect((await operations().findOne({ _id: receipt.id }))?.state).toBe('running')
    await lease.release()
    expect((await operations().findOne({ _id: receipt.id }))?.state).toBe('completed')
    expect(await parked().countDocuments(member)).toBe(0)
    expect(actions.filter((a) => a === 'resume')).toHaveLength(1)
    const ready = await current()
    const remaining = Number(ready?.idleUntil) - Date.now()

    expect(remaining).toBeGreaterThan(110_000)
    expect(remaining).toBeLessThanOrEqual(120_000)
    await cleanup()
    await checkLedger()
  },
)

integration(
  'V16: a refused wake disables only its Routine revision, records one notice pair and cannot replay',
  async () => {
    const { member, flags, step, queue, occurrence, actions, triggerId, cleanup } = await setup()

    flags.free = true
    await queue()
    await step(4)
    expect(actions.includes('resume')).toBe(false)
    const trigger = await agentTriggers().findOne({ _id: triggerId })

    expect(trigger).toMatchObject({ enabled: false, configRevision: 1 })
    const { notifications, incidents } = adminStore()
    const notices = await notifications
      .find({ ...member, triggerId: triggerId.toHexString() })
      .toArray()

    expect(notices.map((n) => n.kind).sort((a, b) => a.localeCompare(b))).toEqual([
      'email',
      'inbox',
    ])
    expect(notices[0]?.ref).toBe(notices[1]?.ref)
    expect(await incidents.findOne({ ref: notices[0]?.ref })).toMatchObject({
      kind: 'routine_blocked',
    })
    await expect(guardCloudRoutine(occurrence.trigger, occurrence.target)).rejects.toThrow()
    expect(
      await notifications.countDocuments({ ...member, triggerId: triggerId.toHexString() }),
    ).toBe(2)
    flags.free = false
    await cleanup()
    await checkLedger()
  },
)
