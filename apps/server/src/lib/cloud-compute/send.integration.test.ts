import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { listTriggers } from '@/lib/agent/trigger-service/read'
import { resetTurnRunner } from '@/lib/agent/turn-runner'
import { cloudStore } from '@/lib/billing/records'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { guardCloudRoutine } from '@/lib/cloud-admin/routine'
import { spreadWithinMinute } from '@/lib/cron'
import { closeDb } from '@/lib/db'
import { cloudSummary } from '@/lib/entitlements/summary'

import { pendingDispatch } from './dispatch'
import { deletePrivateComputer } from './exit/deletion'
import { account, client, isolated, simulatedFleet } from './fixture.test-support'
import { pauseComputer, updateOperation } from './operations'
import { maintainRetention } from './retention'
import { wire } from './send.test-support'
import { operations, parked } from './store'
import { stepFleet } from './worker'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const integration = test.skipIf(!isolated)
const { fleet, actions, flags } = simulatedFleet()

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (isolated) await closeDb()
})
async function step(count = 1) {
  for (let i = 0; i < count; i++) {
    await stepFleet(fleet)
    await pendingDispatch()
  }
}
afterEach(async () => {
  if (!isolated) return
  resetTurnRunner()
  flags.slowJoin = false
  for await (const row of cloudStore().allocations.find({ live: true })) {
    await deletePrivateComputer(row, randomUUID(), {
      computerId: row._id,
      generation: row.generation,
    })
  }
  await step(3)
  await maintainRetention()
  await step(2)
  actions.splice(0)
})

async function chief() {
  const { member, managedOffer } = await account()
  const caller = await client(member.userId, member.teamId)
  const query = `?teamId=${member.teamId}`
  const settings = async () =>
    (await (await caller(`/agent/proactive${query}`)).json()) as {
      dmChannelId: string
      chiefRevision: number
      chiefBotId: string
      managedOffer?: { selectionId: string }
    }
  const before = await settings()
  const introduce = await caller(`/agent/proactive/introduction${query}`, {
    managedOffer,
    expectedChiefRevision: before.chiefRevision,
  })

  expect(introduce.status).toBe(200)
  const after = await settings()
  const post = `/agent/conversations/${after.dmChannelId}/channel-messages${query}`
  const message = {
    text: 'Summarize the attached sales table.',
    id: randomUUID(),
    managedSelectionId: after.managedOffer?.selectionId,
  }

  return { member, caller, settings, after, post, message }
}

integration(
  'V5/V9: a deferred Chief receives each authored post once through its private delivery path',
  async () => {
    const { member, caller, settings, after, post, message } = await chief()
    const { received, errors } = wire(member, fleet)
    const second = await client(member.userId, member.teamId)
    const [result, replay] = await Promise.all([caller(post, message), second(post, message)])

    expect(result.status).toBe(202)
    expect(replay.status).toBe(202)
    const receipt = await result.json()

    expect(await replay.json()).toEqual(receipt)
    expect(await operations().countDocuments(member)).toBe(1)
    expect(await cloudStore().intervals.countDocuments(member)).toBe(1)
    const chat = `/agent/conversations/${after.dmChannelId}?teamId=${member.teamId}`
    const detail = await caller(`${chat}&tail=10&window=1&runtimeState=omit`)

    expect(await detail.json()).toMatchObject({
      messages: [],
      pendingPosts: [
        { id: message.id, role: 'user', parts: [{ type: 'text', text: message.text }] },
      ],
    })
    const probe = await (await caller(`${chat}&messages=omit&runtimeState=omit`)).json()

    expect(probe).toHaveProperty('pendingPostIds')
    expect(probe).not.toHaveProperty('pendingPosts')
    expect(
      (await caller(post, { ...message, id: randomUUID(), text: 'Compare the rows.' })).status,
    ).toBe(202)
    await step(2)
    expect((await settings()).managedOffer).toEqual(after.managedOffer)
    await step(3)
    expect(errors).toEqual([])
    expect((await settings()).managedOffer).toBeUndefined()
    expect(received).toEqual([after.chiefBotId, after.chiefBotId])
    expect(await operations().countDocuments({ ...member, state: 'completed' })).toBe(2)
    expect(
      await agentMessages().countDocuments({ sessionId: after.dmChannelId, role: 'user' }),
    ).toBe(2)
    expect(await (await caller(post, message)).json()).toEqual(receipt)
    expect(await parked().countDocuments(member)).toBe(0)
    expect(actions.filter((a) => a === 'create')).toHaveLength(1)
    expect(actions.filter((a) => a === 'lease')).toHaveLength(2)
  },
)

integration(
  'a ready chat starts once without a fleet tick and respects queued cancellation',
  async () => {
    const { member, caller, post, message } = await chief()
    const { received, errors } = wire(member, fleet)

    expect((await caller(post, message)).status).toBe(202)
    await step(5)
    expect(received).toHaveLength(1)
    const followUp = { id: randomUUID(), text: 'Compare the totals.' }
    const [sent, replay] = await Promise.all([caller(post, followUp), caller(post, followUp)])

    expect(sent.status).toBe(202)
    expect(await replay.json()).toEqual(await sent.json())
    await pendingDispatch()
    expect(received).toHaveLength(2)
    expect(errors).toEqual([])
    const row = await operations().findOne({ ...member, messageId: followUp.id })

    expect(row?.state).toBe('completed')
    expect(row?.dispatchedAt).toBeInstanceOf(Date)
    const active = wire(member, fleet, async () => {
      const queued = await caller(post, { id: randomUUID(), text: 'Cancel this request.' })

      expect(queued.status).toBe(202)
      const { operationId } = (await queued.json()) as { operationId: string }

      await updateOperation(member, randomUUID(), operationId, 'cancel')
      expect((await operations().findOne({ _id: operationId }))?.state).toBe('canceled')
    })

    expect((await caller(post, { id: randomUUID(), text: 'Show totals.' })).status).toBe(202)
    await step()
    expect(active.errors).toEqual([])
    expect(active.received).toHaveLength(1)
    expect(await parked().countDocuments(member)).toBe(0)
    expect(await operations().countDocuments({ ...member, state: 'completed' })).toBe(3)
  },
)

integration('V10: private check-ins need the owner’s approval', async () => {
  const { member, caller, after, post, message } = await chief()
  const targetSessionId = after.chiefBotId
  const query = { ...member, targetSessionId, proactive: { $exists: true } }
  const row = await agentTriggers().findOne(query)

  if (!row) throw new Error('Expected an offered check-in')
  const path = `/agent/triggers/${row._id.toHexString()}?teamId=${member.teamId}`
  const enable = () => caller(path, { enabled: true }, randomUUID(), 'PATCH')

  expect(row.enabled).toBe(false)
  expect((await enable()).status).toBe(409)
  expect(actions).toEqual([])
  wire(member, fleet)
  expect((await caller(post, message)).status).toBe(202)
  await step(5)
  const bot = await agentConversations().findOne({ ...member, sessionId: targetSessionId })

  if (!bot?.runtimeId) throw new Error('Expected a bound Chief')
  expect((await agentTriggers().findOne(query))?.enabled).toBe(false)
  await agentTriggers().updateOne(query, { $set: { enabled: true } })
  await expect(guardCloudRoutine({ ...row, enabled: true }, bot)).rejects.toMatchObject({
    code: 'routine_binding_changed',
  })
  expect((await agentTriggers().findOne(query))?.enabled).toBe(false)
  const enabled = await enable()

  expect(enabled.status).toBe(200)
  expect(await enabled.text()).not.toContain('cloudApproval')
  const saved = await agentTriggers().findOne(query)

  if (!saved?.enabled || !saved.placementRevision) throw new Error('Missing approval')
  expect(saved.proactive?.cloudApproval).toBe(saved.placementRevision)
  await guardCloudRoutine(saved, bot)
  expect(await operations().countDocuments({ ...member, source: 'routine' })).toBe(0)
})

integration('V9: a changed Chief cancels demand before contacting the supplier', async () => {
  const { member, caller, after, post, message } = await chief()

  expect((await caller(post, message)).status).toBe(202)
  await agentConversations().updateOne(
    { sessionId: after.chiefBotId },
    { $set: { 'managedOffer.selectionId': randomUUID() } },
  )
  await step()
  expect(actions).toEqual([])
  expect(await cloudStore().allocations.countDocuments({ ...member, live: true })).toBe(0)
  expect((await operations().findOne(member))?.reason).toBe('chief_changed')
})

integration(
  'V9/V18: an inventory outage preserves one pending post across signed-in clients',
  async () => {
    const { member, caller, post, message } = await chief()
    const second = await client(member.userId, member.teamId)
    const { received, errors } = wire(member, fleet)
    const list = fleet.api.list

    try {
      fleet.api.list = () => Promise.reject(new Error('Inventory unavailable'))
      const accepted = await caller(post, message)

      expect(accepted.status).toBe(202)
      await step(2)
      expect(actions).toEqual([])
      expect(await parked().countDocuments(member)).toBe(1)
      expect(await (await second(post, message)).json()).toEqual(await accepted.json())
    } finally {
      fleet.api.list = list
    }
    await step(4)
    expect(errors).toEqual([])
    expect(received).toHaveLength(1)
    expect(actions.filter((action) => action === 'create')).toHaveLength(1)
    expect(await cloudStore().intervals.countDocuments(member)).toBe(1)
    expect(await parked().countDocuments(member)).toBe(0)
  },
)

async function task() {
  const { member, managedOffer, contactId } = await account()
  const caller = await client(member.userId, member.teamId)
  const other = await client(contactId, member.teamId)
  const sessionId = randomUUID()
  const input = {
    id: sessionId,
    teamId: member.teamId,
    streamId: randomUUID(),
    agentRuntime: 'pi',
    clientCapabilities: { serverQueue: true },
    providerConnectionId: managedOffer.connectionId,
    managedOffer,
    messages: [
      { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Make a report.' }] },
    ],
  }
  const queue = `/agent/conversations/${sessionId}/queue`
  const query = `?teamId=${member.teamId}`
  const send = async () => caller('/agent/chat', input)
  const result = await send()

  if (result.status !== 202) throw new Error(`${String(result.status)} ${await result.text()}`)

  return { member, sessionId, caller, other, queue, query, input, send }
}

integration(
  'V5/V6: a new Task survives refresh and only its sender can take the draft back',
  async () => {
    const { member, caller, other, queue, query, input } = await task()
    const first = input.messages.at(0)

    if (!first) throw new Error('Expected a first message')
    const item = `${queue}/${first.id}${query}`
    const list = await caller(queue + query)

    expect(await list.json()).toMatchObject({ messages: [{ mine: true, text: 'Make a report.' }] })
    expect((await other(queue + query)).ok).toBe(false)
    expect((await other(item, undefined, randomUUID(), 'DELETE')).ok).toBe(false)
    const taken = await caller(item, undefined, randomUUID(), 'DELETE')

    expect(await taken.json()).toMatchObject({ ok: true, text: 'Make a report.' })
    expect(await parked().countDocuments(member)).toBe(0)
    expect(await cloudStore().allocations.countDocuments({ ...member, live: true })).toBe(0)
    const taskFilter = { ...member, sessionId: input.id }
    const original = await agentConversations().findOne(taskFilter)
    const edited = {
      ...input,
      streamId: randomUUID(),
      messages: [{ ...input.messages[0], id: randomUUID() }],
    }
    const response = await caller('/agent/chat', edited)

    expect(response.status).toBe(202)
    const moved = await agentConversations().findOne(taskFilter)

    expect(moved?.runtimeId).not.toBe(original?.runtimeId)
    expect(moved?.settingsHistory).toMatchObject([
      {
        actorId: member.userId,
        via: 'placement',
        runtime: { from: { id: original?.runtimeId }, to: { id: moved?.runtimeId } },
      },
    ])
    const { received, errors } = wire(member, fleet)

    await step(3)
    expect(errors).toEqual([])
    expect(received).toEqual([input.id])
  },
)

integration('V10: two private Bots, cron, one-time and webhook work share one clock', async () => {
  const { member, sessionId, caller, input } = await task()
  const second = randomUUID()
  const { allocations, intervals, runs } = cloudStore()
  const { received, errors } = wire(member, fleet, async () => {
    expect(await runs.countDocuments({ ...member, state: 'active' })).toBe(1)
    expect(await intervals.countDocuments({ ...member, open: true })).toBe(1)
  })
  const response = await caller('/agent/chat', {
    ...input,
    id: second,
    streamId: randomUUID(),
    messages: [{ ...input.messages[0], id: randomUUID() }],
  })

  expect(response.status).toBe(202)
  await agentConversations().updateMany(
    { ...member, sessionId: { $in: [sessionId, second] } },
    { $set: { botOnboarding: 'completed', instructions: 'Make a report.', avatar: 'robot' } },
  )
  const now = new Date()
  const triggers: AgentTrigger[] = [
    { targetSessionId: sessionId, triggerType: 'cron' as const, cronExpression: '0 9 * * *' },
    { targetSessionId: second, triggerType: 'cron' as const, onceAt: now },
    { targetSessionId: second, triggerType: 'webhook' as const },
  ].map((source) => ({
    ...member,
    ...source,
    _id: new ObjectId(),
    name: 'Report',
    messageTemplate: 'Check sales.',
    enabled: true,
    createdAt: now,
    updatedAt: now,
  }))

  await agentTriggers().insertMany(triggers)
  await Promise.all(
    triggers.map((trigger) =>
      fireTrigger(trigger, undefined, {
        runKind: trigger.triggerType === 'webhook' ? 'webhook' : 'scheduled',
        fireId: randomUUID(),
      }),
    ),
  )
  expect(await operations().countDocuments(member)).toBe(5)
  await step(8)
  expect(errors).toEqual([])
  expect(received.filter((id) => id === sessionId)).toHaveLength(2)
  expect(received.filter((id) => id === second)).toHaveLength(3)
  expect(await operations().countDocuments({ ...member, state: 'completed' })).toBe(5)
  expect(await intervals.countDocuments(member)).toBe(1)
  expect(actions.filter((a) => ['create', 'resume'].includes(a))).toEqual(['create'])
  const machine = await allocations.findOne({ ...member, live: true })

  expect(machine?.idleUntil).toEqual(machine?.interactiveUntil)
  expect(machine!.idleUntil!.getTime() - now.getTime()).toBeGreaterThanOrEqual(900_000)
})

integration(
  'V5/V16: Task, retry, explicit pause, scheduled wake and unattended tail share one disk',
  async () => {
    const { member, sessionId, send, caller, input } = await task()
    const saved = await agentConversations().findOne({ ...member, sessionId })

    expect(saved?.initialSessionConfig?.model).toBe('custom-openai/deepseek-flash-test')
    const { received, errors } = wire(member, fleet)

    await step(3)
    expect(errors).toEqual([])
    expect(received).toEqual([sessionId])
    expect((await send()).status).toBe(202)
    const retried = await caller('/agent/chat', { ...input, streamId: randomUUID() })

    expect(await retried.json()).toMatchObject({ status: 'queued', streamId: input.streamId })
    expect(await operations().countDocuments(member)).toBe(1)
    const row = await cloudStore().allocations.findOne({ ...member, live: true })

    if (!row) throw new Error('Expected private assignment')
    await pauseComputer(member, randomUUID(), row._id, row.generation)
    await step(2)
    const now = new Date()
    const trigger: AgentTrigger = {
      _id: new ObjectId(),
      ...member,
      name: 'Report',
      messageTemplate: 'Check sales.',
      targetSessionId: sessionId,
      triggerType: 'cron',
      cronExpression: '0 9 * * *',
      enabled: true,
      updatedAt: now,
      createdAt: now,
    }

    const { insertedId } = await agentTriggers().insertOne(trigger)
    const [preview] = await listTriggers(member, sessionId)
    const expectedSecond = parseInt(spreadWithinMinute(insertedId.toHexString(), '0 9 * * *'), 10)

    expect(new Date(preview?.nextRunAt ?? 0).getUTCSeconds()).toBe(expectedSecond)
    const options = { runKind: 'scheduled' as const, fireId: randomUUID() }

    await fireTrigger(trigger, undefined, options)
    await fireTrigger(trigger, undefined, options)
    await step(3)
    expect(errors).toEqual([])
    expect(received).toEqual([sessionId, sessionId])
    const summary = await cloudSummary(member)

    expect(summary.computer?.runtimeId).toBeTruthy()
    expect(summary.computer?.id).toBe(row._id)
    expect(summary.computer?.generation).toBeGreaterThan(row.generation)
    expect(summary.operations?.filter((o) => o.source === 'routine')).toHaveLength(1)
    expect(Date.parse(summary.computer?.idleUntil ?? '') - Date.now()).toBeLessThanOrEqual(120_000)
    expect(actions.filter((a) => a === 'resume')).toHaveLength(1)
  },
)

integration('a second private Bot starts Ngertiin AI only on the first owner message', async () => {
  const { member, managedOffer } = await account()
  const caller = await client(member.userId, member.teamId)
  const { received, errors } = wire(member, fleet)
  const query = `?teamId=${member.teamId}`
  const create = (data: object) => caller('/agent/bots' + query, data)
  expect((await create({ managedOffer, runtimeId: 'other' })).status).toBe(400)
  expect((await create({ managedOffer: { ...managedOffer, revision: -1 } })).status).toBe(400)
  const made = await create({ title: 'Research', managedOffer })
  expect(made.status).toBe(201)
  const bot = ((await made.json()) as { sessionId: string }).sessionId
  const channel = (
    (await (await caller('/agent/channels' + query, {})).json()) as { sessionId: string }
  ).sessionId
  const path = '/agent/conversations/' + channel
  const added = await caller(path + '/agents' + query, { sessionId: bot })
  expect(added.ok).toBe(true)
  expect(await operations().countDocuments(member)).toBe(0)
  const post = { text: 'Research this topic.', id: randomUUID() }
  const send = () => caller(path + '/channel-messages' + query, post)
  const first = await send()
  expect(first.status).toBe(202)
  await step(5)
  expect(errors).toEqual([])
  expect(received).toEqual([bot])
  expect(await (await send()).json()).toEqual(await first.json())
  expect(await operations().countDocuments(member)).toBe(1)
})
