import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { proactiveDedupeKey } from './proactive'
import { assertProactiveMaySend } from './proactive-send'
import { isProactiveTurn } from './proactive-turn'
import { heartbeatMayBeQuiet, proactiveTurnHidden } from './routine-heartbeat'
import { agentTriggers } from './trigger-db'
import { validateCreateTriggerShape } from './trigger-service/create-validation'
import { workspaceGoals } from './workspace-goals'

const scope = { teamId: `t-${String(Date.now())}`, ownerId: 'owner', sessionId: 'bot' }

// One proactive Routine per Bot, so each case gets its own Bot session.
const botOf = (streamId: string) => ({ ...scope, sessionId: `bot-${streamId}` })

async function seed(streamId: string, run: Record<string, unknown> = {}) {
  const now = new Date()
  await agentTriggers().insertOne({
    _id: new ObjectId(),
    userId: scope.ownerId,
    teamId: scope.teamId,
    name: 'Proactive check-ins',
    triggerType: 'heartbeat',
    targetSessionId: botOf(streamId).sessionId,
    messageTemplate: 'x',
    enabled: true,
    dedupeKey: proactiveDedupeKey(botOf(streamId).sessionId),
    proactive: { activeHours: { from: 8, until: 21 } },
    heartbeatRun: { streamId, scheduledFor: now, startedAt: now, ...run },
    createdAt: now,
    updatedAt: now,
  })
  return botOf(streamId)
}

describe('reserved proactive key', () => {
  const input = {
    name: 'x',
    triggerType: 'heartbeat' as const,
    targetSessionId: 'bot',
    messageTemplate: 'x',
    dedupeKey: 'proactive:bot',
  }
  test('only the server may create it, and only for its own session', () => {
    expect(() => validateCreateTriggerShape(input, { source: 'user' })).toThrow()
    expect(() =>
      validateCreateTriggerShape(
        { ...input, dedupeKey: 'proactive:other' },
        { source: 'automation' },
      ),
    ).toThrow()
    expect(() => validateCreateTriggerShape(input, { source: 'automation' })).not.toThrow()
  })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('proactive visibility', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId: scope.teamId })
    await workspaceGoals().deleteMany({ teamId: scope.teamId })
    await closeDb()
  })

  test('text without an accepted report stays quiet', async () => {
    expect(await heartbeatMayBeQuiet(await seed('s1'), 's1', 'Here is a follow-up')).toBe(true)
  })

  test('an accepted report is visible', async () => {
    expect(
      await heartbeatMayBeQuiet(
        await seed('s2', { reportAccepted: true }),
        's2',
        'Here is a follow-up',
      ),
    ).toBe(false)
  })

  test('a Goal the check started is visible', async () => {
    const bot = await seed('s3')
    const now = new Date()
    await workspaceGoals().insertOne({
      _id: crypto.randomUUID(),
      ...bot,
      title: 'g',
      objective: 'o',
      progress: '',
      state: 'active',
      startedBy: 'bot',
      generation: 1,
      revision: 1,
      sourceMessageIds: [],
      sourceTurnIds: ['s3'],
      createdAt: now,
      updatedAt: now,
    })
    expect(await heartbeatMayBeQuiet(bot, 's3', 'Started a Goal')).toBe(false)
  })

  test('isProactiveTurn matches only the running proactive stream of this Bot', async () => {
    await agentTriggers().insertOne({
      _id: new ObjectId(),
      userId: scope.ownerId,
      teamId: scope.teamId,
      name: 'p',
      triggerType: 'heartbeat',
      targetSessionId: scope.sessionId,
      messageTemplate: 'x',
      enabled: true,
      dedupeKey: proactiveDedupeKey(scope.sessionId),
      heartbeatRun: { streamId: 'live', scheduledFor: new Date(), startedAt: new Date() },
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    expect(await isProactiveTurn(scope, 'live')).toBe(true)
    expect(await isProactiveTurn(scope, 'other')).toBe(false)
    expect(await isProactiveTurn({ ...scope, ownerId: 'someone' }, 'live')).toBe(false)
  })

  test('a Bot-started Goal turn is hidden until its report is accepted', async () => {
    const now = new Date()
    const goal = {
      ...scope,
      title: 'g',
      objective: 'o',
      progress: '',
      state: 'active' as const,
      generation: 1,
      revision: 1,
      sourceMessageIds: [],
      sourceTurnIds: [],
      createdAt: now,
      updatedAt: now,
    }
    await workspaceGoals().insertMany([
      {
        ...goal,
        _id: crypto.randomUUID(),
        startedBy: 'bot',
        inFlight: { streamId: 'g1', startedAt: now },
      },
      {
        ...goal,
        _id: crypto.randomUUID(),
        startedBy: 'bot',
        inFlight: { streamId: 'g2', startedAt: now, reportAccepted: true },
      },
      { ...goal, _id: crypto.randomUUID(), inFlight: { streamId: 'g3', startedAt: now } },
    ])
    expect(await proactiveTurnHidden(scope, 'g1')).toBe(true)
    expect(await proactiveTurnHidden(scope, 'g2')).toBe(false)
    expect(await proactiveTurnHidden(scope, 'g3')).toBeNull()
  })

  test('a proactive turn drafts but never sends, even once it may speak', async () => {
    const bot = await seed('s9', { reportAccepted: true })

    await expect(assertProactiveMaySend(bot, 's9', 'GMAIL_SEND_EMAIL')).rejects.toMatchObject({
      code: 'proactive_send_blocked',
    })
    await expect(
      assertProactiveMaySend(bot, 's9', 'GOOGLECALENDAR_DELETE_EVENT'),
    ).rejects.toMatchObject({
      code: 'proactive_send_blocked',
    })
    expect(await assertProactiveMaySend(bot, 's9', 'GMAIL_CREATE_EMAIL_DRAFT')).toBeUndefined()
    // A person's own turn in the same conversation may send.
    expect(await assertProactiveMaySend(bot, 'human-turn', 'GMAIL_SEND_EMAIL')).toBeUndefined()
    expect(await assertProactiveMaySend(bot, undefined, 'GMAIL_SEND_EMAIL')).toBeUndefined()
  })
})
