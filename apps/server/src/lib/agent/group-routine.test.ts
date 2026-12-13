import { expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { requireGroupRoutineExecutor, resolveGroupRoutineBot } from './group-routine'

import type { AgentConversation } from './db'

const task: AgentConversation = {
  sessionId: 'task',
  userId: 'owner',
  teamId: 'team',
  title: 'Test',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(0),
  lastActiveAt: new Date(0),
}
const bot = { ...task, sessionId: 'bot', avatar: '07-ada' }
const conversations = new Map<string, AgentConversation>([
  ['bot', bot],
  ['other-bot', { ...bot, sessionId: 'other-bot' }],
  ['teammates-bot', { ...bot, sessionId: 'teammates-bot', userId: 'teammate' }],
  ['foreign-bot', { ...bot, sessionId: 'foreign-bot', teamId: 'other-team' }],
  ['archived-bot', { ...bot, sessionId: 'archived-bot', archivedAt: new Date() }],
  ['task', task],
])

useAgentDb({ getConversationBySessionId: async (id) => conversations.get(id) ?? null })

const group: AgentConversation = {
  ...task,
  sessionId: 'group',
  kind: 'channel',
  group: true,
  agentSessionIds: [...conversations.keys()],
  leadAgentSessionId: 'other-bot',
}

test('Automatic uses the eligible lead and falls back to an eligible member', async () => {
  expect((await resolveGroupRoutineBot(group, 'auto'))?.sessionId).toBe('other-bot')
  const fallback = {
    ...group,
    leadAgentSessionId: 'teammates-bot',
    agentSessionIds: ['teammates-bot', 'archived-bot', 'foreign-bot', 'task', 'bot'],
  }

  expect((await resolveGroupRoutineBot(fallback, 'auto'))?.sessionId).toBe('bot')
  expect(await requireGroupRoutineExecutor(group, undefined)).toBe('auto')
})

test('a selected Bot must be active, attached, and belong to the group owner and team', async () => {
  expect(await requireGroupRoutineExecutor(group, 'bot')).toBe('bot')
  for (const id of ['teammates-bot', 'foreign-bot', 'archived-bot', 'not-a-member', 'task']) {
    await expect(requireGroupRoutineExecutor(group, id)).rejects.toMatchObject({
      code: 'routine_executor_unavailable',
    })
  }
  expect(
    await resolveGroupRoutineBot({ ...group, agentSessionIds: ['other-bot'] }, 'bot'),
  ).toBeNull()
  expect(await resolveGroupRoutineBot({ ...group, group: undefined }, 'auto')).toBeNull()
})
