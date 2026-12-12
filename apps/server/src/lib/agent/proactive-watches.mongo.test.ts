import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { assertWatchScope } from '@/lib/claude-code-preview/preview-tools/watches'
import { chiefSelections, proactiveOwners } from '@/lib/agent/chief-store'
import { closeDb, connectDb, db } from '@/lib/db'

import { agentConversations } from './db'
import { proactiveDedupeKey } from './proactive'
import {
  proactiveSignals,
  recordProactiveSignal,
  setupProactiveSignalIndexes,
} from './proactive-signals'
import { proactiveReports } from './proactive-store'
import {
  activeWatches,
  confirmWatch,
  createWatch,
  deleteWatch,
  proactiveWatches,
  setupProactiveWatchIndexes,
  WATCH_LIMIT,
} from './proactive-watches'
import { agentTriggers } from './trigger-db'

const teamId = new ObjectId().toHexString()
const ownerId = new ObjectId().toHexString()
const later = new Date(Date.now() + 3600_000)

async function bot(sessionId: string) {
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
  })
  await agentTriggers().insertOne({
    _id: new ObjectId(),
    userId: ownerId,
    teamId,
    name: 'Proactive check-ins',
    triggerType: 'heartbeat',
    targetSessionId: sessionId,
    messageTemplate: 'x',
    enabled: true,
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
const resetWake = (sessionId: string) =>
  agentTriggers().updateOne(
    { teamId, dedupeKey: proactiveDedupeKey(sessionId) },
    { $set: { heartbeatNextAt: later }, $unset: { proactive: '' } },
  ).then(() =>
    agentTriggers().updateOne(
      { teamId, dedupeKey: proactiveDedupeKey(sessionId) },
      { $set: { proactive: { activeHours: { from: 8, until: 21 } } } },
    ),
  )

const email = (sessionId: string, id: string, from: string, extra: Record<string, unknown> = {}) => ({
  teamId,
  ownerId,
  sessionId,
  kind: 'email_received' as const,
  severity: 'info' as const,
  topicKey: `email:${id}`,
  summary: `Email from ${from}`,
  dedupeKey: `${teamId}:email:${id}`,
  match: { from, subject: 'Hello' },
  ...extra,
})

const watch = (botSessionId: string, filter: Parameters<typeof createWatch>[0]['filter'], extra = {}) =>
  createWatch({ teamId, ownerId, botSessionId, filter, reason: 'The user asked', ...extra })

describe.skipIf(!process.env.TEST_MONGODB_URI)('proactive watches', () => {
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
    await setupProactiveWatchIndexes()
    await bot('bot-mail')
    await bot('bot-alert')
    await bot('bot-limit')
    await bot('bot-overlap')
    await bot('bot-race')
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await proactiveSignals().deleteMany({ teamId })
    await proactiveWatches().deleteMany({ teamId })
    await proactiveReports().deleteMany({ teamId })
    await db()
      .collection('teams')
      .deleteOne({ _id: new ObjectId(teamId) })
    await proactiveOwners().deleteMany({ teamId })
    await chiefSelections().deleteOne({ _id: ownerId })
    await closeDb()
  })

  test('with an email watch, a match wakes the Bot and other mail only waits', async () => {
    const budi = await watch('bot-mail', { source: 'email', from: ['budi@example.com'] })

    expect(await recordProactiveSignal(email('bot-mail', 'other', 'ani@example.com'))).toBe(true)
    expect((await routineOf('bot-mail'))?.heartbeatNextAt).toEqual(later)

    expect(await recordProactiveSignal(email('bot-mail', 'budi', 'Budi <budi@example.com>'))).toBe(true)
    expect((await routineOf('bot-mail'))?.heartbeatNextAt?.getTime()).toBeLessThan(later.getTime())
    const matched = await proactiveSignals().findOne({
      teamId,
      ownerId,
      botSessionId: 'bot-mail',
      topicKey: 'email:budi',
    })

    expect(matched?.watchId).toEqual(budi._id)
    expect(matched?.watchReason).toBe('The user asked')
    expect((await proactiveWatches().findOne({ _id: budi._id }))?.matchCount).toBe(1)
  })

  test('category mail is recorded only when a watch asks for it', async () => {
    await watch('bot-mail', { source: 'email', from: ['news@example.com'] })

    expect(
      await recordProactiveSignal(email('bot-mail', 'promo', 'shop@example.com', { dropUnlessWatched: true })),
    ).toBe(false)
    expect(
      await recordProactiveSignal(email('bot-mail', 'news', 'news@example.com', { dropUnlessWatched: true })),
    ).toBe(true)
  })

  test('a Bot-proposed alert watch wakes as info until confirmed', async () => {
    const triggerId = (await routineOf('bot-alert'))!._id.toHexString()
    const routineFailed = (n: string) => ({
      teamId,
      ownerId,
      sessionId: 'bot-alert',
      kind: 'routine_failed' as const,
      severity: 'info' as const,
      topicKey: `routine:${triggerId}`,
      summary: 'Routine "Deploy" failed',
      ref: { type: 'trigger' as const, id: triggerId },
      dedupeKey: `${teamId}:routine:${n}`,
    })
    const proposed = await watch('bot-alert', { source: 'routine', triggerId }, { severity: 'alert' })

    await recordProactiveSignal(routineFailed('1'))
    expect((await routineOf('bot-alert'))?.proactive?.wake?.severity).toBe('info')

    await confirmWatch('bot-alert', proposed._id.toHexString())
    await resetWake('bot-alert')
    await recordProactiveSignal(routineFailed('2'))
    expect((await routineOf('bot-alert'))?.proactive?.wake?.severity).toBe('alert')
  })

  test('overlapping Watches count a duplicate event once and prefer a confirmed, specific alert', async () => {
    const id = 'bot-overlap'
    const general = await watch(id, { source: 'email', from: ['partner'] })
    const specific = await watch(id, { source: 'email', threadId: 'order' }, { severity: 'alert' })
    const broad = await watch(
      id,
      { source: 'email', subjectContains: 'stock' },
      { severity: 'alert' },
    )

    await confirmWatch(id, broad._id.toHexString())
    await confirmWatch(id, specific._id.toHexString())
    const notice = email(id, 'order', 'partner', {
      match: { from: 'partner', subject: 'stock', threadId: 'order' },
    })

    expect(await recordProactiveSignal(notice)).toBe(true)
    expect(await recordProactiveSignal(notice)).toBe(false)
    const signal = await proactiveSignals().findOne({ teamId, ownerId, botSessionId: id })

    expect(signal?.severity).toBe('alert')
    expect(signal?.watchId).toEqual(specific._id)
    for (const item of [general, broad, specific])
      expect((await proactiveWatches().findOne({ _id: item._id }))?.matchCount).toBe(1)
    const urgent = email(id, 'urgent', 'partner', { severity: 'alert' })

    expect(await recordProactiveSignal(urgent)).toBe(true)
    expect(
      (await proactiveSignals().findOne({ teamId, ownerId, topicKey: 'email:urgent' }))?.severity,
    ).toBe('alert')
  })

  test('parallel Watch requests cannot overspend the per-turn limit', async () => {
    const now = new Date()

    await agentTriggers().updateOne(
      { teamId, targetSessionId: 'bot-race' },
      {
        $set: {
          heartbeatRun: {
            streamId: 'race',
            occurrence: 'same-check',
            startedAt: now,
            scheduledFor: now,
          },
        },
      },
    )
    const created = await Promise.allSettled(
      Array.from({ length: 7 }, (_, i) =>
        watch(
          'bot-race',
          { source: 'card', cardId: String(i) },
          { streamId: 'race', autonomous: true },
        ),
      ),
    )

    expect(created.filter((result) => result.status === 'fulfilled')).toHaveLength(5)
    const active = await activeWatches('bot-race')

    expect(active).toHaveLength(5)
    await deleteWatch('bot-race', active[0]!._id.toHexString())
    await agentTriggers().updateOne(
      { teamId, targetSessionId: 'bot-race' },
      { $set: { 'heartbeatRun.streamId': 'retry' } },
    )
    await expect(
      watch(
        'bot-race',
        { source: 'card', cardId: 'more' },
        { streamId: 'retry', autonomous: true },
      ),
    ).rejects.toMatchObject({ code: 'watch_turn_limit' })
  })

  test('a human can request six Watches together, retries use one slot and the Bot still caps at twenty', async () => {
    const first = await Promise.all(
      Array.from({ length: 3 }, () =>
        watch('bot-limit', { source: 'card', cardId: 'c0' }, { streamId: 's1' }),
      ),
    )

    expect(new Set(first.map((item) => item._id.toHexString())).size).toBe(1)
    for (let i = 1; i < 6; i++)
      await watch('bot-limit', { source: 'card', cardId: `c${String(i)}` }, { streamId: 's1' })
    expect(await activeWatches('bot-limit')).toHaveLength(6)
    for (let i = 6; i < WATCH_LIMIT; i++)
      await watch('bot-limit', { source: 'card', cardId: `c${String(i)}` })
    await expect(watch('bot-limit', { source: 'card', cardId: 'over' })).rejects.toMatchObject({
      code: 'watch_limit',
      details: { remaining: 0 },
    })
    expect(
      (await watch('bot-limit', { source: 'card', cardId: 'c0' }, { streamId: 's1' }))
        .alreadyWatching,
    ).toBe(true)

    await proactiveWatches().updateOne(
      { botSessionId: 'bot-limit' },
      { $set: { expiresAt: new Date(0) } },
    )
    expect(await activeWatches('bot-limit')).toHaveLength(WATCH_LIMIT - 1)
    await watch('bot-limit', { source: 'card', cardId: 'fits' })
  })

  test('scope: another owner’s Routine or a Goal this Bot does not run is refused', async () => {
    const scope = { teamId, ownerId, sessionId: 'bot-mail' }
    const foreign = new ObjectId()

    await agentTriggers().insertOne({
      ...(await routineOf('bot-alert'))!,
      _id: foreign,
      userId: 'someone-else',
      dedupeKey: 'other',
    })
    await expect(assertWatchScope(scope, { source: 'routine', triggerId: foreign.toHexString() })).rejects.toThrow()
    const own = await routineOf('bot-alert')

    await expect(assertWatchScope(scope, { source: 'routine', triggerId: own!._id.toHexString() })).resolves.toBeUndefined()
    await expect(assertWatchScope(scope, { source: 'goal', goalId: 'nope' })).rejects.toThrow()
    await expect(assertWatchScope(scope, { source: 'card', cardId: 'nope' })).rejects.toThrow()
    await expect(assertWatchScope(scope, { source: 'email' })).rejects.toThrow()
  })
})
