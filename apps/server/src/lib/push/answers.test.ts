import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import {
  revokeAllUserSessions,
  revokeOtherUserSessions,
  revokeUserSession,
} from '@/lib/identity/sessions'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useDb } from '@/lib/test/doubles/db'
import { useDecisionAnswer } from '@/lib/test/doubles/decision-answer'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLiveTurn } from '@/lib/test/doubles/live-turn'
import { useMessageAttribution } from '@/lib/test/doubles/message-attribution'
import { usePendingQueue } from '@/lib/test/doubles/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { pushAnswerRoutes } from '@/routes/push-answers'

import { answerTokens } from './answers'
import { pushDeviceStore } from './devices'

import type { AnswerGrant } from './answers'
import type { PushDeviceRegistration } from './devices'
import type { AgentConversation } from '@/lib/agent/db'

const userId = 'b'.repeat(24)
const teamId = 'a'.repeat(24)
const signIn = 'c'.repeat(24)
const phone: PushDeviceRegistration = {
  token: 'phone',
  deviceId: 'my-phone',
  platform: 'ios',
  environment: 'sandbox',
  lockScreenAnswers: true,
  liveActivityStartToken: 'activity',
}
const app = new Hono().route('/push', pushAnswerRoutes)
app.onError(errorHandler)
const runtime = useFakeRuntimeRequests()
const keys = new Map<string, { raw: string; ttl: number }>()
const redis = {
  async set(key: string, raw: string, ex: string, ttl: number, nx: string) {
    if (ex !== 'EX' || nx !== 'NX' || keys.has(key)) return null
    keys.set(key, { raw, ttl })
    return 'OK'
  },
  async getdel(key: string) {
    const entry = keys.get(key)
    keys.delete(key)
    return entry?.raw ?? null
  },
}
let memory = portabilityDb()
let source: AgentConversation
let dm: AgentConversation
let member: boolean
let answer: unknown
let event: unknown
let grant: AnswerGrant
let token: string
let queued: boolean
let available: boolean
useRedis({ withRedis: async (op) => (available ? op(redis as never) : null) })
useDb({
  db: () => ({
    collection(name: string) {
      const coll = memory.collection(name)
      // This fixture compares ids by reference. Sign-in queries construct fresh ObjectIds.
      if (name !== 'users' && name !== 'user_sessions') return coll
      const byId = (filter: Record<string, unknown>) =>
        filter._id instanceof ObjectId ? { ...filter, _id: String(filter._id) } : filter
      return {
        ...coll,
        findOne: async (filter: Record<string, unknown>) => {
          const row = await coll.findOne(byId(filter))
          return row ? { ...row, _id: new ObjectId(row._id) } : null
        },
        deleteOne: (filter: Record<string, unknown>) => coll.deleteOne(byId(filter)),
        deleteMany: (filter: { userId: string; _id?: { $ne: ObjectId } }) =>
          coll.deleteMany(
            filter._id ? { ...filter, _id: { $ne: String(filter._id.$ne) } } : filter,
          ),
      }
    },
  }),
})
useIdentity({ getTeamMembership: async () => (member ? { role: 'MEMBER' } : null) })
useAgentDb({
  getReadableConversation: async (id, who, team) =>
    who === userId && team === teamId ? (id === 'bot' ? source : id === 'dm' ? dm : null) : null,
  recordAgentEvent: (args) => {
    event = args
  },
})
useLiveTurn({
  getLiveTurn: async () => ({
    startedAt: null,
    updatedAt: null,
    parts: [{ type: 'tool', id: 'call', name: 'Terminal', input: { command: 'echo example' } }],
  }),
})
usePendingQueue({ queuedAnswers: async () => new Set(queued ? ['q'] : []) })
useMessageAttribution({ createMessageMetadata: async () => ({ sender: { displayName: 'Owner' } }) })
useConversationComputer({ canReplyIn: async () => true })
useDecisionAnswer({
  answerDecision: async (args) => {
    answer = args
  },
})

const post = (value: string, payload: object = { decision: 'approved' }) =>
  app.request('/push/answers', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: value, ...payload }),
  })
const register = (update: Partial<PushDeviceRegistration> = {}) =>
  pushDeviceStore.register(userId, { ...phone, ...update }, signIn)
const devices = () => pushDeviceStore.listForUser(userId)

beforeEach(async () => {
  available = true
  member = true
  queued = false
  answer = undefined
  event = undefined
  keys.clear()
  memory = portabilityDb()
  memory.rows('users').push({ _id: userId, createdAt: new Date() })
  memory
    .rows('user_sessions')
    .push({ _id: signIn, userId, createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000) })
  source = {
    sessionId: 'bot',
    userId,
    teamId,
    avatar: 'ada',
    claudeCodePreviewContext: {
      activeChannelId: 'dm',
      activeTurnKey: 'turn',
      activeTurnKind: 'ordinary',
    },
    inputRequests: [
      {
        id: 'q',
        channelId: 'dm',
        category: 'preference',
        question: 'What time?',
        status: 'open',
        askedAt: new Date(),
      },
    ],
  } as unknown as AgentConversation
  dm = {
    sessionId: 'dm',
    userId,
    teamId,
    kind: 'channel',
    generalAccess: 'none',
    participantIds: [userId],
    agentSessionIds: ['bot'],
    watcherIds: [userId],
  } as AgentConversation
  const expiresAt = Date.now() + 60_000
  runtime.records.set('bot:wait', {
    wait: {
      kind: 'agent-permission',
      sessionId: 'bot',
      userId,
      waitId: 'wait',
      createdAt: Date.now(),
      ref: 'call',
      expiresAt,
    },
    decision: null,
  })
  await register()
  const [device] = await devices()
  grant = {
    userId,
    teamId,
    sessionId: 'bot',
    channelId: 'dm',
    kind: 'permission',
    id: 'wait',
    authSessionId: signIn,
    deviceId: phone.deviceId,
    registrationId: device!.registrationId!,
    expiresAt,
  }
  token = (await answerTokens.mint(grant, 300))!
})

test('one decision can be answered once, including concurrent taps, with only a bounded hash lookup', async () => {
  expect(token).toBeTruthy()
  expect(JSON.stringify([...keys])).not.toContain(token)
  expect(keys.values().next().value?.ttl).toBeLessThanOrEqual(60)
  await register()
  const statuses = await Promise.all([post(token), post(token)])
  expect(statuses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 410])
  expect(runtime.records.get('bot:wait')?.decision).toMatchObject({
    payload: { decision: 'approved' },
  })
  expect(event).toMatchObject({
    conversationId: 'bot',
    userId,
    event: 'decision.answered',
    data: { requestId: 'wait', decision: 'approved', via: 'notification' },
  })
  expect((await post(token)).status).toBe(410)
})

test('a missing token store, exhausted deadline, or already answered wait cannot authorize anything', async () => {
  available = false
  expect(await answerTokens.mint(grant, 80)).toBeNull()
  available = true
  expect(await answerTokens.mint({ ...grant, expiresAt: Date.now() }, 60)).toBeNull()
  runtime.restart()
  expect((await post(token)).status).toBe(410)
  expect(event).toBeUndefined()
})

for (const [name, change] of Object.entries({
  'same wait id but a different request deadline': () => {
    runtime.records.get('bot:wait')!.wait.expiresAt = grant.expiresAt + 10_000
  },
  'lost membership': () => {
    member = false
  },
  'unwatched DM': () => {
    dm.watcherIds = []
  },
  'archived DM': () => {
    dm.archivedAt = new Date()
  },
  'different Bot': () => {
    dm.agentSessionIds = ['other-bot']
  },
  'shared audience': () => {
    dm.participantIds = [userId, 'someone']
  },
  'different owner': () => {
    source.userId = 'someone'
  },
  'different turn destination': () => {
    source.claudeCodePreviewContext!.activeChannelId = 'other'
  },
  'different team': () => {
    source.teamId = 'another-team'
  },
  'disabled account': () => {
    memory.rows('users')[0]!.deletedAt = new Date()
  },
  'invalidated credentials': () => {
    memory.rows('users')[0]!.sessionsInvalidBefore = Date.now() / 1000 + 1
  },
  'expired session': () => {
    memory.rows('user_sessions')[0]!.expiresAt = new Date(0)
  },
  'revoked session': () => revokeUserSession(userId, signIn),
  'opt-out followed by opt-in': async () => {
    await register({ lockScreenAnswers: false })
    await register()
  },
  'reused phone token after account switch': () =>
    pushDeviceStore.register('another-user', phone, 'another-session'),
})) {
  test(name + ' invalidates an existing answer button', async () => {
    await change()
    expect((await post(token)).status).toBe(410)
    expect(runtime.records.get('bot:wait')?.decision).toBeNull()
    expect(event).toBeUndefined()
    expect(keys.size).toBe(0)
  })
}

const question = async () =>
  (await answerTokens.mint(
    {
      ...grant,
      kind: 'question',
      id: 'q',
      expected: {
        category: 'preference',
        version: source.inputRequests![0]!.askedAt.toISOString(),
      },
    },
    60,
  ))!

test('only the original version of a simple, unqueued question reaches the shared answer handler', async () => {
  const value = await question()
  expect((await post(value, { text: '  Tomorrow  ' })).status).toBe(200)
  expect(answer).toMatchObject({
    requestId: 'q',
    answer: { text: 'Tomorrow' },
    actor: { id: userId },
    teamId,
  })
  expect((await post(value, { text: 'Again' })).status).toBe(410)
  answer = undefined
  queued = true
  expect((await post(await question(), { text: 'Already queued' })).status).toBe(410)
  queued = false
  const changed = await question()
  source.inputRequests![0]!.updatedAt = new Date(Date.now() + 10_000)
  expect((await post(changed, { text: 'Changed' })).status).toBe(410)
  const sensitive = await question()
  source.inputRequests![0]!.secretName = 'SECRET'
  expect((await post(sensitive, { text: 'Sensitive' })).status).toBe(410)
  expect(answer).toBeUndefined()
})

test('revocation cleans up only affected phones, including revoking other sessions and all sessions', async () => {
  const second = 'd'.repeat(24)
  memory.rows('user_sessions').push({ ...memory.rows('user_sessions')[0], _id: second })
  memory.rows('push_devices').push({
    ...memory.rows('push_devices')[0],
    token: 'other',
    deviceId: 'other',
    authSessionId: second,
  })
  expect(await revokeOtherUserSessions(userId, signIn)).toBe(1)
  expect(memory.rows('push_devices').map((d) => d.deviceId)).toEqual([phone.deviceId])
  await revokeAllUserSessions(userId)
  expect(memory.rows('push_devices')).toEqual([])
})

test('an old provider failure cannot drop a refreshed card token or a newer registration', async () => {
  const clear = pushDeviceStore.clearLiveActivityStartToken
  await register({ liveActivityStartToken: 'new' })
  await clear(userId, phone.deviceId, 'activity')
  await clear('other', phone.deviceId, 'new')
  await clear(userId, 'other', 'new')
  expect((await devices())[0]?.liveActivityStartToken).toBe('new')
  await clear(userId, phone.deviceId, 'new')
  expect((await devices())[0]?.liveActivityStartToken).toBeUndefined()
  await register({ lockScreenAnswers: false })
  await pushDeviceStore.removeToken(phone.token, grant.registrationId)
  expect(await devices()).toHaveLength(1)
})
