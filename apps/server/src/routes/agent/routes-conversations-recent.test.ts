import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationsListView } from '@/lib/test/doubles/conversations-list-view'
import { useIdentity } from '@/lib/test/doubles/identity'

import { agent } from './router'

import type { AgentConversation } from '@/lib/agent/db'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const caller = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let asked: unknown[][] = []

useIdentity({
  authenticateToken: async () => ({ user: { id: caller } }),
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useAgentDb({
  getReadableConversation: async (...scope) => {
    asked.push(scope)

    return scope[0] === 'private' ? null : ({ sessionId: scope[0] } as AgentConversation)
  },
})
useConversationsListView({
  serializeConversationList: (async (conversations: AgentConversation[]) =>
    conversations.map(({ sessionId }) => ({ sessionId }))) as never,
})
const app = new Hono().route('/agent', agent).onError(errorHandler)
const recent = (ids: string) =>
  app.request(`/agent/conversations/recent?teamId=${teamId}&ids=${ids}`, {
    headers: { authorization: 'Bearer test-token' },
  })

beforeEach(() => {
  asked = []
})

test('recent chats are checked one by one for the caller, and one they may not read is left out', async () => {
  const response = await recent('s2,private,s1,s2')

  expect(response.status).toBe(200)
  const { conversations } = (await response.json()) as { conversations: { sessionId: string }[] }

  expect(conversations.map((c) => c.sessionId)).toEqual(['s2', 's1'])
  expect(asked).toEqual([
    ['s2', caller, teamId],
    ['private', caller, teamId],
    ['s1', caller, teamId],
  ])
})

test('a list of recent chats is bounded', async () => {
  const response = await recent(Array.from({ length: 21 }, (_, i) => `s${i}`).join(','))

  expect(response.status).toBe(400)
  expect(asked).toEqual([])
})
