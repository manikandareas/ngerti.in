// Use a throwaway MongoDB and Redis together. No provider or model is contacted.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import Redis from 'ioredis'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, revokeUserSession, userSessions } from '@/lib/identity/sessions'
import { useRedis } from '@/lib/test/doubles/redis'
import { createPushAnswerRoute } from '@/routes/push-answers'

import { answerTokens } from './answers'
import { registeredForAnswers } from './decision-access'
import { pushDeviceStore, setupPushDeviceIndexes } from './devices'

const url = process.env.TEST_REDIS_URL
const mongo = process.env.TEST_MONGODB_URI
const enabled = !!url && !!mongo && mongo === process.env.MONGODB_URI
const redis = enabled ? new Redis(url!) : null

useRedis({ withRedis: (op) => (redis ? op(redis as never) : Promise.resolve(null)) })

describe.skipIf(!enabled)('lock screen answers with Redis and MongoDB', () => {
  const _id = new ObjectId()
  const userId = _id.toHexString()
  const device = {
    deviceId: 'qa-' + userId,
    token: 'test-' + userId,
    platform: 'android' as const,
    environment: 'production' as const,
    lockScreenAnswers: true,
  }
  let session: string
  let handled = 0
  const app = new Hono().route(
    '/push',
    createPushAnswerRoute({
      registered: registeredForAnswers,
      take: answerTokens.take,
      permission: async () => {
        handled += 1
        return true
      },
      question: async () => false,
    }),
  )

  app.onError(errorHandler)

  beforeAll(async () => {
    await connectDb()
    await setupPushDeviceIndexes()
    await db()
      .collection('users')
      .insertOne({ _id, createdAt: new Date(), email: userId + '@qa.invalid' })
    await createUserSession(userId)
    session = (await userSessions().findOne({ userId }))!._id.toHexString()
    await pushDeviceStore.register(userId, device, session)
  })

  afterAll(async () => {
    redis?.disconnect()
    await db().collection('push_devices').deleteMany({ userId })
    await userSessions().deleteMany({ userId })
    await db().collection('users').deleteOne({ _id })
    await closeDb()
  })

  async function issue() {
    const [phone] = await pushDeviceStore.listForUser(userId)
    const token = await answerTokens.mint(
      {
        userId,
        teamId: 'qa',
        sessionId: 'bot',
        id: 'wait',
        kind: 'permission',
        expiresAt: Date.now() + 60_000,
        deviceId: device.deviceId,
        authSessionId: session,
        registrationId: phone!.registrationId!,
      },
      60,
    )

    if (!token) throw new Error('The local Redis instance did not accept the grant')
    return async () =>
      (
        await app.request('/push/answers', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token, decision: 'rejected' }),
        })
      ).status
  }

  test('only one concurrent response wins; turning answers off and revoking sign-in retire outstanding actions', async () => {
    const answer = await issue()
    const codes = await Promise.all(Array.from({ length: 8 }, answer))

    expect(codes.filter((code) => code === 200)).toHaveLength(1)
    expect(codes.filter((code) => code === 410)).toHaveLength(7)
    const stale = await issue()

    await pushDeviceStore.register(userId, { ...device, lockScreenAnswers: false }, session)
    await pushDeviceStore.register(userId, device, session)
    expect(await stale()).toBe(410)
    const last = await issue()

    await revokeUserSession(userId, session)
    expect(await last()).toBe(410)
    expect(await pushDeviceStore.listForUser(userId)).toEqual([])
    expect(handled).toBe(1)
  })
})
