import { beforeEach, expect, test } from 'bun:test'

import { cliTokenDenied } from '@/lib/identity/cli-tokens'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChiefStore } from '@/lib/test/doubles/chief-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'
import { FakeCoordinationStore } from '@/lib/test/fake-coordination-store'

import { reportAssignment } from './bot-assignments'
import {
  isActiveChief,
  requireChief,
  ownedBot,
  requirePeerManagement,
  updateManagedBot,
} from './bot-management'

import type { AgentConversation } from './db'

const store = new FakeCoordinationStore()
let selected: string | undefined

function selectChief() {
  selected = 'chief'
  bot('chief').isChiefOfStaff = true
}
const actor = { userId: 'u', teamId: 't', sessionId: 'chief', locale: 'en' }
const worker = { ...actor, sessionId: 'worker' }
let member = true
const queued: string[] = []

useChiefStore({
  hasChiefRole: async (bot) => member && bot != null && selected === bot.sessionId,
})
useDb({ db: () => ({ collection: store.collection }) })
useAgentDb({
  getConversationBySessionId: async (id) =>
    store.rows.agent_conversations?.find((row) => row.sessionId === id) ?? null,
})
const installIdentity = useIdentity({
  getTeamMembership: async () => (member ? { role: 'MEMBER' } : null),
})

useThreadQueue({
  enqueueTaskReport: async (id) => {
    queued.push(id)
  },
})

const bot = (id: string) =>
  store.rows.agent_conversations![id === 'chief' ? 0 : 1]! as AgentConversation

beforeEach(() => {
  member = true
  selected = undefined
  queued.length = 0
  store.rows = {
    agent_conversations: [
      { sessionId: 'chief', userId: 'u', teamId: 't', avatar: '07-ada', title: 'Chief' },
      { sessionId: 'worker', userId: 'u', teamId: 't', avatar: '07-ada', title: 'Worker' },
    ],
  }
})

test('only a live, owned, top-level Chief has authority, including after revocation', async () => {
  expect(isActiveChief(bot('chief'), actor)).toBe(false)
  await expect(requireChief(actor)).rejects.toThrow('Chief of Staff')
  selectChief()
  expect(isActiveChief(bot('chief'), actor)).toBe(true)
  await updateManagedBot(actor, 'worker', { title: 'Writer' })
  expect(bot('worker').title).toBe('Writer')
  await expect(ownedBot({ ...actor, teamId: 'other' }, 'worker')).rejects.toThrow('Bot not found')
  selected = 'worker' // Even a stale projection cannot grant management rights.
  await expect(updateManagedBot(actor, 'worker', { title: 'Unexpected' })).rejects.toThrow(
    'Chief of Staff',
  )
  expect(bot('worker').title).toBe('Writer')
})

test('ordinary Bots cannot manage peers, and parents do not confer Chief rights', async () => {
  await expect(requirePeerManagement(worker, bot('worker'), bot('chief'))).rejects.toThrow(
    'Chief of Staff',
  )
  selectChief()
  await requirePeerManagement(actor, bot('chief'), bot('worker'))
  expect(isActiveChief({ ...bot('chief'), parentSessionId: 'worker' }, actor)).toBe(false)
  expect(isActiveChief({ ...bot('chief'), archivedAt: new Date() }, actor)).toBe(false)
  member = false
  await expect(requireChief(actor)).rejects.toThrow('Chief of Staff')
  expect(
    cliTokenDenied({ kind: 'run' }, 'PATCH', '/agent/conversations/chief/chief-of-staff'),
  ).toBeTruthy()
})

test('assignment reports belong to their assigned worker and do not reparent it', async () => {
  store.rows.agent_bot_assignments = [
    {
      _id: 'assignment',
      userId: 'u',
      teamId: 't',
      workerBotId: 'worker',
      coordinatorBotId: 'chief',
      status: 'queued',
    },
  ]
  store.rows.agent_messages = [
    { sessionId: 'worker', userId: 'u', messageId: 'bot-assignment-assignment' },
  ]
  const report = {
    assignmentId: 'assignment',
    reportId: 'r1',
    status: 'ready' as const,
    summary: 'Draft ready for review.',
  }

  await expect(reportAssignment(actor, report)).rejects.toThrow('Only the Bot')
  await reportAssignment(worker, report)
  await reportAssignment(worker, report)
  expect(store.rows.agent_task_reports).toHaveLength(1)
  expect(queued[0]).toBe(queued[1])
  expect(bot('worker').parentSessionId).toBeUndefined()
})

test('the role endpoint requires a sign-in session and rejects direct role toggles', async () => {
  const { ObjectId } = await import('mongodb')
  const ownerId = new ObjectId().toHexString()
  const teamId = new ObjectId().toHexString()
  const otherId = new ObjectId().toHexString()
  let identity = ownerId
  let signedIn = false

  store.rows.agent_conversations = [
    { sessionId: 'chief', userId: ownerId, teamId, avatar: '07-ada', title: 'Chief' },
  ]
  installIdentity({
    getTeamMembership: async () => ({ role: 'MEMBER' }),
    authenticateToken: async () =>
      ({
        user: { id: identity, email: 'test@example.invalid', name: 'Test' },
        cacheHit: false,
        provider: 'ngertiin',
        ...(signedIn ? { sessionId: 'verified-session' } : { agentRun: true }),
      }) as never,
  })
  await import('@/routes/agent/routes-conversations-avatar')
  const { agent } = await import('@/routes/agent/router')
  const { errorHandler } = await import('@/lib/errors')

  agent.onError(errorHandler)
  const set = (enabled: boolean) =>
    agent.request(`/conversations/chief/chief-of-staff?teamId=${teamId}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ isChiefOfStaff: enabled }),
    })

  expect((await set(true)).status).toBe(403)
  signedIn = true
  identity = otherId
  expect((await set(true)).status).toBe(400)
  identity = ownerId
  expect((await set(true)).status).toBe(400)
  expect((await set(false)).status).toBe(400)
  expect(store.rows.agent_conversations![0]!.isChiefOfStaff).toBeUndefined()
})
