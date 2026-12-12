import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { chiefSelections, proactiveOwners } from '@/lib/agent/chief-store'
import { closeDb, connectDb, db } from '@/lib/db'

import { agentConversations } from './db'
import { proactiveDedupeKey } from './proactive'
import {
  consumeSignals,
  pendingSignals,
  proactiveSignals,
  recordProactiveSignal,
  resolveSignalBot,
  setupProactiveSignalIndexes,
  wakeProactiveCheck,
} from './proactive-signals'
import { privateBotChatId } from './proactive-turn'
import { agentTriggers } from './trigger-db'

const teamId = new ObjectId().toHexString()
const ownerId = new ObjectId().toHexString()
const later = new Date(Date.now() + 3600_000)

async function bot(sessionId: string, extra: Record<string, unknown> = {}, enabled = true) {
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    userId: ownerId,
    teamId,
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    avatar: '07-ada',
    createdAt: now,
    lastActiveAt: now,
    ...extra,
  } as never)
  await agentTriggers().insertOne({
    _id: new ObjectId(),
    userId: ownerId,
    teamId,
    name: 'Proactive check-ins',
    triggerType: 'heartbeat',
    targetSessionId: sessionId,
    messageTemplate: 'x',
    enabled,
    dedupeKey: proactiveDedupeKey(sessionId),
    heartbeatIntervalSeconds: 3600,
    heartbeatNextAt: later,
    proactive: { activeHours: { from: 8, until: 21 } },
    createdAt: now,
    updatedAt: now,
  })
}

const routineOf = (sessionId: string) =>
  agentTriggers().findOne({ teamId, dedupeKey: proactiveDedupeKey(sessionId) })

const signal = (sessionId: string | undefined, dedupeKey: string, severity: 'alert' | 'info' = 'info') => ({
  teamId,
  ownerId,
  sessionId,
  kind: 'goal_blocked' as const,
  severity,
  topicKey: `goal:${dedupeKey}`,
  summary: 'Goal blocked: waiting for access',
  dedupeKey: `${teamId}:${dedupeKey}`,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('proactive signals', () => {
  beforeAll(async () => {
    await connectDb()
    const userId = new ObjectId(ownerId)

    await db()
      .collection('teams')
      .insertOne({
        _id: new ObjectId(teamId),
        name: 'Signals',
        ownerID: userId,
        avatarUrl: '',
        contactEmails: [],
        members: [{ userId, role: 'ADMINISTRATOR', joinedAt: new Date() }],
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    await setupProactiveSignalIndexes()
    await bot('bot-a')
    await bot('bot-off', {}, false)
    await bot('chief', { isChiefOfStaff: true, generalAccess: 'none' })
    const { ensureChief } = await import('./chief-setup')

    await ensureChief({ teamId, ownerId })
    await agentConversations().insertOne({
      sessionId: 'plain-task',
      userId: ownerId,
      teamId,
      title: 'ungrouped',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })
    await agentConversations().insertOne({
      sessionId: 'task-a',
      userId: ownerId,
      teamId,
      parentSessionId: 'bot-a',
      title: 'task',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await proactiveSignals().deleteMany({ teamId })
    await db()
      .collection('teams')
      .deleteOne({ _id: new ObjectId(teamId) })
    await proactiveOwners().deleteMany({ teamId })
    await chiefSelections().deleteOne({ _id: ownerId })
    await closeDb()
  })

  test('the receiving Bot: itself, the Bot above a Task, else the Chief of Staff', async () => {
    expect(await resolveSignalBot({ teamId, ownerId, sessionId: 'bot-a' })).toBe('bot-a')
    expect(await resolveSignalBot({ teamId, ownerId, sessionId: 'task-a' })).toBe('bot-a')
    expect(await resolveSignalBot({ teamId, ownerId, sessionId: 'plain-task' })).toBe('chief')
    // An opted-out source must not pass its private facts to the Chief.
    expect(await resolveSignalBot({ teamId, ownerId, sessionId: 'bot-off' })).toBeUndefined()
    expect(await resolveSignalBot({ teamId, ownerId, sessionId: 'unknown' })).toBeUndefined()
    expect(
      await resolveSignalBot({ teamId, ownerId: 'someone-else', sessionId: 'bot-a' }),
    ).toBeUndefined()
  })

  test('a signal is stored once and wakes the check within a minute', async () => {
    const before = Date.now()

    await recordProactiveSignal(signal('task-a', 'dup'))
    await recordProactiveSignal(signal('task-a', 'dup'))
    const pending = await pendingSignals('bot-a')

    expect(pending.filter((item) => item.dedupeKey.endsWith(':dup'))).toHaveLength(1)
    const routine = await routineOf('bot-a')

    expect(routine?.heartbeatNextAt?.getTime()).toBeLessThanOrEqual(before + 61_000)
    expect(routine?.proactive?.wake?.severity).toBe('info')
  })

  test('wakes are rate-limited per severity, and alert outranks info', async () => {
    const now = new Date()

    const previousDue = (await routineOf('bot-a'))?.heartbeatNextAt
    // Just woken by the info signal above: another info within 10 minutes is limited.

    expect(await wakeProactiveCheck(teamId, ownerId, 'bot-a', 'info', now)).toBe(false)
    expect(
      await wakeProactiveCheck(teamId, ownerId, 'bot-a', 'alert', new Date(now.getTime() + 30_000)),
    ).toBe(true)
    expect((await routineOf('bot-a'))?.proactive?.wake?.severity).toBe('alert')
    expect(
      await wakeProactiveCheck(teamId, ownerId, 'bot-a', 'info', new Date(now.getTime() + 14 * 60_000)),
    ).toBe(true)
    expect((await routineOf('bot-a'))?.heartbeatNextAt).toEqual(previousDue)
    // An earlier alert is not downgraded by a later info wake.
    expect((await routineOf('bot-a'))?.proactive?.wake?.severity).toBe('alert')
  })

  test('a running check is never touched; its signal waits', async () => {
    await agentTriggers().updateOne(
      { teamId, dedupeKey: proactiveDedupeKey('chief') },
      { $set: { heartbeatRun: { streamId: 'running', scheduledFor: new Date(), startedAt: new Date() } } },
    )
    await recordProactiveSignal(signal('plain-task', 'while-running', 'alert'))
    const routine = await routineOf('chief')

    expect(routine?.heartbeatNextAt?.getTime()).toBe(later.getTime())
    expect(await pendingSignals('chief')).toHaveLength(1)
  })

  test("a Bot's private chat is the channel with only it and its owner", async () => {
    const chat = (sessionId: string, extra: Record<string, unknown>) =>
      agentConversations().insertOne({
        sessionId,
        userId: ownerId,
        teamId,
        kind: 'channel',
        title: sessionId,
        firstMessage: '',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
        ...extra,
      } as never)

    await chat('group', { agentSessionIds: ['bot-a', 'chief'] })
    await chat('shared', { agentSessionIds: ['bot-a'], participantIds: [ownerId, 'teammate'] })
    expect(await privateBotChatId(teamId, ownerId, 'bot-a')).toBeUndefined()
    await chat('legacy', { agentSessionIds: ['bot-a'], participantIds: [ownerId] })
    await chat('solo-group', { agentSessionIds: ['bot-a'], generalAccess: 'none', group: true })
    await chat('external', { agentSessionIds: ['bot-a'], generalAccess: 'none', external: 'slack' })
    expect(await privateBotChatId(teamId, ownerId, 'bot-a')).toBeUndefined()
    await chat('dm-a', {
      agentSessionIds: ['bot-a'],
      participantIds: [ownerId],
      generalAccess: 'none',
    })
    expect(await privateBotChatId(teamId, ownerId, 'bot-a')).toBe('dm-a')
  })

  test('consumed signals leave the pending list', async () => {
    const pending = await pendingSignals('bot-a')

    await consumeSignals(
      pending.map((item) => item._id),
      'check-1',
    )
    expect(await pendingSignals('bot-a')).toHaveLength(0)
    const consumed = await proactiveSignals().findOne({ _id: pending[0]?._id })

    expect(consumed?.consumedBy).toBe('check-1')
  })
})
