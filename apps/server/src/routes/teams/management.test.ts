import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useIdentity } from '@/lib/test/doubles/identity'

import { workspaceClient } from '../workspace-client'

import type { TransferTeamOwnershipResult } from '@/lib/identity/team-roles'
import type { NgertiinTeam, NgertiinTeamMember } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/middleware/auth'

const MEMBER: NgertiinTeamMember = {
  id: 'member-1',
  email: 'member@example.com',
  name: 'Member',
  username: 'member',
  avatarURL: '',
  language: 'en',
  createdAt: '2026-10-02T00:00:00.000Z',
  role: 'VIEWER',
  joinedAt: '2026-10-02T00:00:00.000Z',
}
const REMOVED = { ...MEMBER, id: 'removed-1', removedAt: '2026-10-02T01:00:00.000Z' }
const REJOINED_TOMBSTONE = { ...REMOVED, id: MEMBER.id, role: 'EDITOR' as const }
const EARLIER_REMOVED = { ...REMOVED, role: 'ADMINISTRATOR' as const }
const WORKSPACE: NgertiinTeam = {
  id: '0123456789abcdef01234567',
  name: 'Release Team',
  avatarUrl: '',
  ownerID: 'owner',
  contactEmails: [],
  allowedEmailDomains: [],
  agentRuntime: 'claude-code',
  createdAt: '2026-10-02T00:00:00.000Z',
  billing: { activated: false, active: false },
}

const TRANSFER_RESULTS: Record<string, TransferTeamOwnershipResult> = {
  '000000000000000000000001': 'transferred',
  '000000000000000000000002': 'member_not_found',
  '000000000000000000000003': 'self',
  '000000000000000000000004': 'forbidden',
}

useIdentity({
  getTeamMembers: (teamId, opts) => {
    if (teamId !== 'team-1') return Promise.resolve([])

    return Promise.resolve(
      opts?.includeRemoved ? [REJOINED_TOMBSTONE, MEMBER, EARLIER_REMOVED, REMOVED] : [MEMBER],
    )
  },
  transferTeamOwnership: (_teamId, newOwnerId) => Promise.resolve(TRANSFER_RESULTS[newOwnerId]!),
  updateTeamMemberRole: (_teamId, _memberId, role) =>
    Promise.resolve({ kind: 'updated', member: { ...MEMBER, role } } as never),
  updateTeam: async (_teamId, _actor, input) => ({
    ...WORKSPACE,
    name: input.name ?? WORKSPACE.name,
  }),
  setTeamAllowedEmailDomains: async (_teamId, domains) => ({
    ...WORKSPACE,
    allowedEmailDomains: domains,
  }),
  setTeamAgentRuntime: async (_teamId, runtime) => ({ ...WORKSPACE, agentRuntime: runtime }),
  deleteTeam: async (_teamId, actor) => (actor === WORKSPACE.ownerID ? 'deleted' : 'forbidden'),
  leaveTeam: async () => 'owner',
})

// Which team's cloud computers were looked up to close someone's open agents on them.
const boxLookups: string[] = []

useAgentDeviceStore({
  listTeamBoxes: async (teamId: string) => {
    boxLookups.push(teamId)

    return []
  },
})

const { registerTeamManagementRoutes } = await import('./management')

function createApp(
  teamId = 'team-1',
  role: TeamAuthVariables['teamRole'] = 'ADMINISTRATOR',
  actor = 'owner',
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('teamRole', role)
    c.set('userId', actor)
    c.set('userEmail', 'owner@release-lab.example')
    await next()
  })
  registerTeamManagementRoutes(app)

  return app
}

test('workspace Team controls retain editor, administrator, and owner gates', async () => {
  const path = `/teams/${WORKSPACE.id}`
  const workspace = (role: TeamAuthVariables['teamRole'], actor: string) => {
    const teamRoutes = new Hono().route(path, createApp(WORKSPACE.id, role, actor))
    const app = new Hono().route(
      '/_workspace',
      workspaceClient((request) => {
        if (request.headers.get('authorization') !== 'Bearer test-session')
          return new Response(null, { status: 401 })

        return teamRoutes.fetch(request)
      }),
    )

    return (method: string, suffix = '', body?: unknown) =>
      app.request(`/_workspace${path}${suffix}`, {
        method,
        headers: {
          'x-ngertiin-client': 'workspace',
          cookie: 'ngertiin_session=test-session',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      })
  }
  const view = workspace('VIEWER', 'viewer')
  const edit = workspace('EDITOR', 'editor')
  const admin = workspace('ADMINISTRATOR', 'admin')
  const owner = workspace('ADMINISTRATOR', 'owner')

  expect((await view('PATCH', '', { name: 'New title' })).status).toBe(403)
  expect((await view('PUT', '/avatar', {})).status).toBe(403)
  expect(await (await edit('PATCH', '', { name: 'New title' })).json()).toMatchObject({
    name: 'New title',
    role: 'EDITOR',
  })
  expect((await edit('PUT', '/allowed-email-domains', { enabled: true })).status).toBe(403)
  expect(
    await (await admin('PUT', '/allowed-email-domains', { enabled: true })).json(),
  ).toMatchObject({
    allowedEmailDomains: ['release-lab.example'],
  })
  expect((await edit('PUT', '/agent-runtime', { runtime: 'codex' })).status).toBe(403)
  expect(await (await admin('PUT', '/agent-runtime', { runtime: 'codex' })).json()).toMatchObject({
    agentRuntime: 'codex',
  })
  expect((await admin('DELETE')).status).toBe(403)
  expect((await owner('POST', '/leave')).status).toBe(409)
  expect((await owner('DELETE')).status).toBe(204)
})

describe('GET /members/:memberId', () => {
  test('returns the member from the current team', async () => {
    const response = await createApp().request('/members/member-1')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ member: MEMBER })
  })

  test('prefers the active membership after a rejoin even when removed rows are included', async () => {
    const response = await createApp().request('/members/member-1?includeRemoved=true')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ member: MEMBER })
  })

  test('returns 404 for missing or other-team members', async () => {
    expect((await createApp().request('/members/unknown')).status).toBe(404)
    expect((await createApp('team-2').request('/members/member-1')).status).toBe(404)
  })

  test('excludes removed members unless explicitly requested', async () => {
    expect((await createApp().request('/members/removed-1')).status).toBe(404)
    const response = await createApp().request('/members/removed-1?includeRemoved=true')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ member: REMOVED })
  })
})

function transfer(userId: string) {
  return createApp().request('/transfer-ownership', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId }),
  })
}

describe('POST /transfer-ownership', () => {
  test('returns 204 once ownership moves', async () => {
    expect((await transfer('000000000000000000000001')).status).toBe(204)
  })

  test('maps refusals to their status codes', async () => {
    expect((await transfer('000000000000000000000002')).status).toBe(404)
    expect((await transfer('000000000000000000000003')).status).toBe(409)
    expect((await transfer('000000000000000000000004')).status).toBe(403)
  })

  test('rejects a malformed userId', async () => {
    expect((await transfer('not-an-id')).status).toBe(400)
  })
})

describe('PATCH /members/:memberId', () => {
  test('changing a role leaves what the person has open on the team’s computers alone', async () => {
    boxLookups.length = 0
    for (const role of ['EDITOR', 'VIEWER'] as const) {
      const response = await createApp().request('/members/000000000000000000000009', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })

      expect(response.status).toBe(200)
    }
    // Since #1391 a team role confers nothing on a computer: only its access list does.
    expect(boxLookups).toEqual([])
  })
})
