import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatSlackBound } from '@/lib/test/doubles/chat-slack-bound'
import { useIdentity } from '@/lib/test/doubles/identity'

import { workspaceClient } from '../workspace-client'

import { agent } from './router'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const otherTeam = 'cccccccccccccccccccccccc'
const caller = 'bbbbbbbbbbbbbbbbbbbbbbbb'

let recorded: string[] = []
let participants: string[] = []
let kinds: string[] = []
let forks: Record<string, Partial<AgentConversation>> = {}
let importedMessages: AgentMessage[] = []

useIdentity({
  authenticateToken: async () => ({ user: { id: caller } }),
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useChatSlackBound({ isTranscriptSyncBlockedBySlackBinding: async () => false })
useAgentDb({
  getReadableConversation: async (_session, _user, team) =>
    team === teamId
      ? { sessionId: 's1', userId: 'owner', teamId, participantIds: participants }
      : null,
  getConversationBySessionId: async (sessionId) => forks[sessionId] ?? null,
  getConversationMessagesHead: async (_sessionId, _userId, count) =>
    importedMessages.slice(0, count),
  syncConversationTranscript: async ({
    sessionId,
    userId,
    teamId: team,
    agentRuntime,
    messages,
  }) => {
    const isNew = !forks[sessionId]

    forks[sessionId] = {
      sessionId,
      userId,
      teamId: team,
      agentRuntime,
      messageCount: messages.length,
    }
    importedMessages = messages.map(({ id, role, parts }, index) => ({
      sessionId,
      userId,
      messageId: id,
      index,
      role,
      parts,
      createdAt: new Date(),
      updatedAt: new Date(),
    }))

    return { isNew }
  },
  recordMessageEditedInFork: async (sessionId, actorId, forkSessionId, kind) => {
    kinds.push(kind ?? 'message_edited')
    recorded.push(`${sessionId}:${actorId}:${forkSessionId}`)
  },
})
const app = new Hono().route('/agent', agent)

app.route(
  '/_workspace',
  workspaceClient((request) => app.fetch(request)),
)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 403 | 404 }).status ?? 500),
)
beforeEach(() => {
  recorded = []
  kinds = []
  importedMessages = []
  participants = [caller]
  forks = { f1: { sessionId: 'f1', userId: caller, teamId } }
})
const linkFork = (forkSessionId = 'f1', team = teamId, path = 'edit-forks') =>
  app.request(`/agent/conversations/s1/${path}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify({ forkSessionId, teamId: team }),
  })
const linkFromWorkspace = (path: 'forks' | 'edit-forks', fetchSite = 'same-origin') =>
  app.request(`/_workspace/agent/conversations/s1/${path}?teamId=${teamId}`, {
    method: 'POST',
    headers: {
      'x-ngertiin-client': 'workspace',
      'sec-fetch-site': fetchSite,
      cookie: 'ngertiin_session=test-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ forkSessionId: 'f1' }),
  })

test('links the conversation to the fork its edited message ran in', async () => {
  expect((await linkFork()).status).toBe(200)
  expect(recorded).toEqual([`s1:${caller}:f1`])
})

test('a viewer who cannot reply cannot leave the line', async () => {
  participants = []
  expect((await linkFork()).status).toBe(403)
  expect(recorded).toEqual([])
})

test("never links someone else's chat as the fork", async () => {
  forks = { f1: { sessionId: 'f1', userId: 'owner', teamId } }
  expect((await linkFork()).status).toBe(404)
  expect(recorded).toEqual([])
})

test('never links a fork from another team, a missing one, or itself', async () => {
  forks = { f1: { sessionId: 'f1', userId: caller, teamId: otherTeam } }
  expect((await linkFork()).status).toBe(404)
  expect((await linkFork('missing')).status).toBe(404)
  forks = { s1: { sessionId: 's1', userId: caller, teamId } }
  expect((await linkFork('s1')).status).toBe(404)
  expect(recorded).toEqual([])
})

test('another team cannot see the conversation', async () => {
  expect((await linkFork('f1', otherTeam)).status).toBe(404)
  expect(recorded).toEqual([])
})

test('a readable source can record a normal fork before any new turn', async () => {
  participants = []
  expect((await linkFork('f1', teamId, 'forks')).status).toBe(200)
  expect(recorded).toEqual([`s1:${caller}:f1`])
  expect(kinds).toEqual(['conversation_forked'])
})

test('normal forks enforce the same destination ownership and team scope', async () => {
  forks = { f1: { sessionId: 'f1', userId: 'owner', teamId } }
  expect((await linkFork('f1', teamId, 'forks')).status).toBe(404)
  forks = { f1: { sessionId: 'f1', userId: caller, teamId: otherTeam } }
  expect((await linkFork('f1', teamId, 'forks')).status).toBe(404)
  expect((await linkFork('missing', teamId, 'forks')).status).toBe(404)
  expect(recorded).toEqual([])
})

test('workspace Task copies preserve source permission and destination ownership', async () => {
  expect((await linkFromWorkspace('forks', 'cross-site')).status).toBe(403)
  participants = []
  expect((await linkFromWorkspace('edit-forks')).status).toBe(403)
  expect((await linkFromWorkspace('forks')).status).toBe(200)
  forks = { f1: { sessionId: 'f1', userId: caller, teamId: otherTeam } }
  expect((await linkFromWorkspace('forks')).status).toBe(404)
  expect(recorded).toEqual([`s1:${caller}:f1`])
})

test('workspace Task imports hydrate the previous chunk before linking the stored copy', async () => {
  forks = { s1: { sessionId: 's1', userId: 'owner', teamId, agentRuntime: 'codex' } }
  const put = (sessionId: string, id: string, baseIndex?: number) =>
    app.request(`/_workspace/agent/conversations/${sessionId}/transcript?teamId=${teamId}`, {
      method: 'PUT',
      headers: {
        'x-ngertiin-client': 'workspace',
        cookie: 'ngertiin_session=test-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        import: true,
        title: 'Task copy',
        agentRuntime: 'codex',
        baseIndex,
        messages: [{ id, role: 'user', parts: [{ type: 'text', text: id }] }],
      }),
    })

  expect((await put('s1', 'overwrite')).status).toBe(403)
  expect((await linkFromWorkspace('forks')).status).toBe(404)
  expect((await put('f1', 'first')).status).toBe(200)
  expect((await put('f1', 'second', 1)).status).toBe(200)
  expect(importedMessages.map(({ messageId }) => messageId)).toEqual(['first', 'second'])
  expect(forks.f1).toMatchObject({ userId: caller, teamId, messageCount: 2 })
  expect((await linkFromWorkspace('forks')).status).toBe(200)
})
