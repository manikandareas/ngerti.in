// Retries of "+" on Bots that run at the same time. Against a real MongoDB replica set.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import '@/routes/agent'
import { setupAutoModeIndexes } from '@/lib/agent/auto-mode/store'
import { setupAgentIndexes } from '@/lib/agent/db/events'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers, setupTriggerIndexes } from '@/lib/agent/trigger-db'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { agent } from './router'

const teamId = new ObjectId().toHexString()
const people = [new ObjectId().toHexString(), new ObjectId().toHexString()] as const
const authorizations = () => db().collection('auto_mode_authorizations')
const app = new Hono().route('/agent', agent)

app.onError(errorHandler)
useIdentity({
  authenticateToken: async (token) => ({ user: { id: token } }) as never,
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
})

const create = async (userId: string, key: string, title = 'Biji') => {
  const response = await app.request(`/agent/bots?teamId=${teamId}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${userId}`,
      'content-type': 'application/json',
      'idempotency-key': key,
    },
    body: JSON.stringify({ title, onboarding: true }),
  })

  return { status: response.status, body: (await response.json()) as { sessionId: string } }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('retried Bot creation', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAgentIndexes()
    await setupAutoModeIndexes()
    await setupTriggerIndexes()
  })
  afterAll(async () => {
    const userId = { $in: [...people] }

    await agentTriggers().deleteMany({ userId })
    await triggerHistory().deleteMany({ userId })
    await authorizations().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('concurrent requests make one Bot, one permission mode and one check-in', async () => {
    const [userId] = people

    for (let round = 0; round < 10; round += 1) {
      const key = `round-${String(round)}`
      const answers = await Promise.all(Array.from({ length: 8 }, () => create(userId, key)))

      answers.push(await create(userId, key))
      expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 201))
      expect(new Set(answers.map(({ body }) => JSON.stringify(body))).size).toBe(1)
      const { sessionId } = answers[0]!.body

      expect(await agentConversations().countDocuments({ teamId, userId })).toBe(round + 1)
      expect(await authorizations().countDocuments({ conversationId: sessionId })).toBe(1)
      expect(await agentTriggers().countDocuments({ targetSessionId: sessionId })).toBe(1)
    }
  })

  test('a different payload conflicts, and the same key of another person is another Bot', async () => {
    const [mine, theirs] = people
    const race = await Promise.all([create(mine, 'shared', 'A'), create(mine, 'shared', 'B')])
    const other = await create(theirs, 'shared', 'A')

    expect(race.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 409])
    expect(other.status).toBe(201)
    expect(race.map(({ body }) => body.sessionId)).not.toContain(other.body.sessionId)
  })
})
