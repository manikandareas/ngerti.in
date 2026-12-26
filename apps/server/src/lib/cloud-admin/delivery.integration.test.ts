import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { runCloudNotifications } from './delivery'
import {
  computer,
  customer,
  enabled,
  fund,
  privateContent,
  startFixture,
} from './fixture.test-support'
import { provisionOwner } from './identity'
import { deliverOwnerAlerts } from './owner-alerts'
import { guardCloudRoutine } from './routine'
import { adminStore } from './store'

import type { Sample } from './fixture.test-support'

const integration = test.skipIf(!enabled)
const realFetch = globalThis.fetch
const realEmail = { ...config.email }
const realAlertEmail = config.cloudAdmin.alertEmail
let sample: Sample
let machine: Awaited<ReturnType<typeof computer>>
let sent: { to: string[]; subject: string; text: string; html: string }[]
let reply: () => Promise<Response>

beforeAll(async () => {
  if (!enabled) return
  await startFixture()
  sample = await fund(await customer())
  machine = await computer(sample)
})
beforeEach(() => {
  sent = []
  reply = () => Promise.resolve(new Response('{}'))
  Object.assign(config.email, {
    resendApiKey: 'fixture',
    from: 'Ngertiin <fixture@example.invalid>',
  })
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string) as (typeof sent)[number])

    return reply()
  }) as unknown as typeof fetch
})
afterEach(() => {
  config.cloudAdmin.alertEmail = realAlertEmail
  globalThis.fetch = realFetch
  Object.assign(config.email, realEmail)
})
afterAll(async () => {
  if (enabled) await closeDb()
})

async function blockedRoutine() {
  const trigger = await machine.routine()

  config.cloud.stopped = true
  try {
    await expect(guardCloudRoutine(trigger, machine.conversation)).rejects.toThrow('paused')
  } finally {
    config.cloud.stopped = false
  }
  const triggerId = trigger._id!.toHexString()
  const email = () => adminStore().notifications.findOne({ triggerId, kind: 'email' })
  const { ref, _id } = (await email())!

  return { trigger, ref, _id, email, incident: () => adminStore().incidents.findOne({ ref }) }
}

integration(
  'the private owner receives one minimal alert per open incident, even with concurrent polls',
  async () => {
    config.cloudAdmin.alertEmail = 'owner@example.invalid'
    const { ref, incident } = await blockedRoutine()

    await expect(deliverOwnerAlerts()).rejects.toThrow()
    expect((await incident())?.ownerAlert).toBe('queued')
    await provisionOwner(crypto.randomUUID())
    await Promise.all([deliverOwnerAlerts(), deliverOwnerAlerts()])
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toEqual(['owner@example.invalid'])
    expect(sent[0]?.text).toContain(ref)
    for (const value of [sample.teamId, sample.userId, privateContent])
      expect(JSON.stringify(sent)).not.toContain(value)
    expect((await incident())?.ownerAlert).toBe('accepted')
    reply = () => Promise.reject(new Error('Unknown delivery'))
    await runCloudNotifications()
    await deliverOwnerAlerts()
    await deliverOwnerAlerts()
    expect((await incident())?.ownerAlert).toBe('uncertain')
    expect(sent).toHaveLength(3)
  },
)

integration('concurrent workers send one private email to the Routine owner', async () => {
  const { ref, email, incident } = await blockedRoutine()

  await Promise.all([runCloudNotifications(), runCloudNotifications(), runCloudNotifications()])
  await runCloudNotifications()
  expect(sent).toHaveLength(1)
  expect(sent[0]?.to).toEqual([`${sample.userId}@example.invalid`])
  expect(sent[0]?.text).toContain(ref)
  expect(JSON.stringify(sent)).not.toContain(privateContent)
  expect((await email())?.state).toBe('sent')
  expect((await incident())?.revision).toBe(1)
})

integration('an uncertain send reopens its incident once and is never repeated', async () => {
  const { email, incident } = await blockedRoutine()

  reply = () => Promise.reject(new Error('Connection lost after the request'))
  await runCloudNotifications()
  await runCloudNotifications()
  expect(sent).toHaveLength(1)
  expect(await email()).toMatchObject({ state: 'failed', failure: 'uncertain' })
  expect(await incident()).toMatchObject({ state: 'open', next: 'contact_customer', revision: 2 })
})

integration(
  'a worker lost mid-send leaves a failure, while a live claim is untouched',
  async () => {
    const lost = await blockedRoutine()
    const live = await blockedRoutine()
    const { notifications } = adminStore()

    await notifications.updateOne(
      { _id: lost._id },
      { $set: { state: 'sending', attempt: 'lost', claimedAt: new Date(Date.now() - 180_000) } },
    )
    await notifications.updateOne(
      { _id: live._id },
      { $set: { state: 'sending', attempt: 'live', claimedAt: new Date() } },
    )
    await runCloudNotifications()
    expect(sent).toHaveLength(0)
    expect(await lost.email()).toMatchObject({ state: 'failed', failure: 'uncertain' })
    expect((await lost.incident())?.next).toBe('contact_customer')
    expect((await live.email())?.state).toBe('sending')
  },
)

integration('only a rate limit returns an email to the queue', async () => {
  const limited = await blockedRoutine()

  reply = () => Promise.resolve(new Response('', { status: 429 }))
  await runCloudNotifications()
  expect(sent).toHaveLength(1)
  expect((await limited.email())?.state).toBe('queued')
  reply = () => Promise.resolve(new Response('', { status: 403 }))
  await runCloudNotifications()
  await runCloudNotifications()
  expect(sent).toHaveLength(2)
  expect(await limited.email()).toMatchObject({ state: 'failed', failure: 'refused' })
})

integration('missing email configuration reaches the operator queue', async () => {
  const { email, incident } = await blockedRoutine()

  config.email.resendApiKey = undefined
  await runCloudNotifications()
  expect(sent).toHaveLength(0)
  expect(await email()).toMatchObject({ state: 'failed', failure: 'unconfigured' })
  expect((await incident())?.next).toBe('contact_customer')
})

integration('a resumed Routine or removed owner is never emailed', async () => {
  const resumed = await blockedRoutine()

  await agentTriggers().updateOne({ _id: resumed.trigger._id }, { $set: { enabled: true } })
  await runCloudNotifications()
  expect((await resumed.email())?.state).toBe('cancelled')

  const removed = await blockedRoutine()

  await teams().updateOne(
    { _id: new ObjectId(sample.teamId), 'members.userId': new ObjectId(sample.userId) },
    { $set: { 'members.$.deletedAt': new Date() } },
  )
  await runCloudNotifications()
  expect((await removed.email())?.state).toBe('cancelled')
  expect(sent).toHaveLength(0)
})
