// The conditional writes behind a Lock Screen card, against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { liveActivityStore as store, setupLiveActivityIndexes } from './live-activity-store'

const at = (ms: number) => new Date(1_000_000 + ms)
const sessionId = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const card = {
  token: `android:${sessionId}`,
  userId: sessionId,
  platform: 'android' as const,
  environment: 'production' as const,
}
const row = { teamId: 'team', title: 'One' }

describe.skipIf(!process.env.TEST_MONGODB_URI)('stored Live Activity state', () => {
  beforeAll(async () => {
    await connectDb()
    await setupLiveActivityIndexes()
  })
  afterAll(async () => {
    await db()
      .collection('push_live_activity_sessions')
      .deleteMany({ sessionId: { $in: [sessionId, other] } })
    await closeDb()
  })

  test('one of many equal states is sent, also for a new session', async () => {
    const changes = await Promise.all(
      Array.from({ length: 8 }, () =>
        store.advance(sessionId, { phase: 'running', step: 'think' }, at(0)),
      ),
    )

    expect(changes.filter(Boolean)).toHaveLength(1)
    expect(changes.find(Boolean)).toMatchObject({
      send: 'phase',
      session: { tokens: [], startedAt: at(0) },
    })
  })

  test('a step waits, is released once, and keeps the row where it was', async () => {
    const read = { phase: 'running', step: 'read' } as const

    expect((await store.advance(sessionId, read, at(1_000)))?.send).toBe('later')
    expect(await store.advance(sessionId, read, at(2_000))).toBeNull()
    const released = await Promise.all([1, 2].map(() => store.advance(sessionId, null, at(15_000))))

    expect(released.filter(Boolean)).toHaveLength(1)
    expect(await store.get(sessionId)).toMatchObject({ sentStep: 'read', updatedAt: at(0) })
  })

  test('an ended card keeps its token only on sessions that moved on', async () => {
    const done = await store.addToken(sessionId, card, row)

    await new Promise((resolve) => setTimeout(resolve, 5))
    await store.addToken(other, card, row)
    await store.removeToken(card.token, done.updatedAt)

    expect((await store.get(sessionId))?.tokens).toEqual([])
    expect((await store.get(other))?.tokens).toHaveLength(1)
  })
})
