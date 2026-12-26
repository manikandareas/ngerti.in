import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { changedBy, writeTrigger } from '@/lib/agent/trigger-history'
import { grantPersonal, openAccount } from '@/lib/billing/grants'
import { cloudStore } from '@/lib/billing/records'
import { prepareCloudStorage } from '@/lib/billing/storage'
import { connectDb, db } from '@/lib/db'
import { AI_CONSENT_VERSION } from '@/lib/identity/ai-consent'
import { teams, users } from '@/lib/identity/shared'
import { assertCloudConfig } from '@/lib/instance/cloud'
import { claimComputer, requestDeletion, requestPause } from '@/lib/metering/allocations'
import { confirmDeleted, confirmPaused, confirmReady } from '@/lib/metering/observations'
import { claimCommand } from '@/lib/metering/outbox'
import { beginRun } from '@/lib/metering/runs'

import { privateConfig } from './settings'
import { preparePrivateStorage } from './store'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

export const enabled =
  config.cloud.fixtures &&
  Boolean(config.cloudAdmin.ownerId) &&
  Boolean(config.cloudAdmin.mfaKey) &&
  /^ngertiin_cloud_test_[a-z0-9]+$/.test(config.mongoDb) &&
  /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(config.mongoUri)
export const id = () => new ObjectId().toHexString()
export const input = (teamId: string, actorId = 'fixture') => ({
  teamId,
  actorId,
  key: randomUUID(),
  reason: 'test',
})
export const privateContent = 'private-do-not-return'

export async function person(userId = id()) {
  if (!enabled) throw new Error('Require an isolated local Cloud test database')
  const now = new Date()

  await users().insertOne({
    _id: new ObjectId(userId),
    email: `${userId}@example.invalid`,
    name: privateContent,
    username: userId,
    avatarURL: '',
    language: 'en',
    createdAt: now,
    updatedAt: now,
    aiConsent: { accepted: true, version: AI_CONSENT_VERSION, updatedAt: now },
  })

  return userId
}
export async function startFixture() {
  if (!enabled || !privateConfig().local) throw new Error('Use a local synthetic owner')
  assertCloudConfig(config)
  await connectDb()
  if (await db().listCollections().hasNext()) throw new Error('Use a fresh database')
  await prepareCloudStorage()
  await preparePrivateStorage()

  return person(privateConfig().ownerId)
}
export async function customer(existingUser?: string) {
  const contactId = await person()

  const userId = existingUser ?? (await person())
  const now = new Date()
  const teamId = id()

  await teams().insertOne({
    _id: new ObjectId(teamId),
    ownerID: new ObjectId(contactId),
    name: privateContent,
    avatarUrl: '',
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: [contactId, userId].map((uid) => ({
      userId: new ObjectId(uid),
      role: uid === contactId ? 'ADMINISTRATOR' : 'EDITOR',
      joinedAt: now,
    })),
  })

  return { teamId, userId, contactId }
}

export type Sample = Awaited<ReturnType<typeof customer>>
export const grant = (sample: Sample) => ({
  action: 'grant' as const,
  ...sample,
  accountRevision: 0,
  credits: 100,
  seconds: 3600,
  days: 28,
})
export async function fund(s: Sample, credits = 100) {
  await openAccount(input(s.teamId), s.contactId)
  await grantPersonal(input(s.teamId), {
    beneficiary: s.userId,
    revision: 1,
    credits,
    seconds: 3600,
    start: new Date(),
    end: new Date(Date.now() + 86400_000),
    sourceId: randomUUID(),
  })

  return s
}
export async function workerCommand(
  target: string,
  kind: 'pause' | 'provision' | 'resume' | 'delete',
) {
  const evt = await cloudStore().events.findOne({ kind, target, state: 'queued' })

  if (!evt) throw new Error('Expected queued command')
  const claim = await claimCommand(evt._id, 'test-worker')

  if (!claim) throw new Error('Could not claim command')

  return claim
}
export async function computer(s: Sample) {
  const { teamId, userId } = s
  const create = await claimComputer(input(teamId, userId), {
    revision: 2,
    seconds: 1200,
    modelPayer: 'cloud',
  })
  const machine = await cloudStore().allocations.findOne({ _id: create.id })

  if (!machine) throw new Error('Missing test allocation')
  const proof = { machineId: randomUUID(), diskId: randomUUID(), workspace: 'fixture' }
  const startedAt = new Date()

  await confirmReady(await workerCommand(machine._id, 'provision'), {
    ...proof,
    deviceId: machine.deviceId,
    reference: randomUUID(),
    startedAt,
    observedAt: new Date(),
    hardStop: machine.hardStop,
  })
  const now = new Date()
  const sessionId = randomUUID()
  const runtimeId = machine.deviceId
  const conversation = {
    teamId,
    userId,
    sessionId,
    title: privateContent,
    firstMessage: privateContent,
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    generalAccess: 'none' as const,
    runtimeId,
    providerConnectionId: 'cloud-fixture:flash-v1',
  }

  await agentConversations().insertOne(conversation)
  const finishPause = async () =>
    confirmPaused(await workerCommand(machine._id, 'pause'), {
      ...proof,
      reference: randomUUID(),
      observedAt: new Date(),
    })
  const start = async (worker = 'test-worker') => {
    const run = await beginRun(input(teamId, userId), {
      sessionId,
      worker,
      allocationId: machine._id,
      generation: machine.generation,
      revision: 2,
    })

    return {
      teamId,
      userId,
      worker,
      runId: run.id,
      fence: run.revision,
      generation: machine.generation,
    }
  }
  const routine = async () => {
    const trigger: AgentTrigger = {
      _id: new ObjectId(),
      teamId,
      userId,
      name: privateContent,
      messageTemplate: privateContent,
      triggerType: 'cron',
      cronExpression: '0 9 * * *',
      targetSessionId: sessionId,
      createdAt: now,
      updatedAt: now,
      enabled: true,
    }

    await writeTrigger({ after: trigger, by: changedBy(userId) }, async (session) => {
      await agentTriggers().insertOne(trigger, { session })

      return true
    })

    return trigger
  }

  // Return capacity through the same state transitions as the synthetic worker.
  const retire = async () => {
    await requestPause({ teamId, userId }, machine._id, machine.generation)
    await finishPause()
    await requestDeletion(input(teamId), userId, machine._id, machine.generation, new Date())
    await confirmDeleted(await workerCommand(machine._id, 'delete'), {
      ...proof,
      reference: randomUUID(),
      observedAt: new Date(),
      snapshotsDeleted: true,
    })
  }

  return { machine, conversation, finishPause, start, routine, retire }
}
