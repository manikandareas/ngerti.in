import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationRuntimeMove } from '@/lib/test/doubles/conversation-runtime-move'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useRuntimeRegistry } from '@/lib/test/doubles/runtime-registry'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { requireAuth, requireTeamMember } from '@/middleware/auth'
import { registerRuntimeFileRoutes } from '@/routes/teams/runtime-files'
import { workspaceClient } from '@/routes/workspace-client'

import type { TeamAuthVariables } from '@/middleware/auth'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const otherTeam = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const ownerId = 'cccccccccccccccccccccccc'
const memberId = 'dddddddddddddddddddddddd'
const runtimeId = 'local_owner_mac_codex'
const endpoints = ['first', 'second'].map((id) => ({
  runtimeId: id,
  url: `wss://${id}.fixture.test/acp`,
}))
let checks = 0
const moves: unknown[] = []
const memory = portabilityDb()

useDb({ db: () => memory })
const conversation = {
  sessionId: 'task',
  userId: ownerId,
  teamId,
  runtimeId,
  runtimeLabel: 'Next',
  previousRuntimeUrls: endpoints.map((entry) => entry.url),
  title: 'Report',
  settingsHistory: [
    {
      at: new Date(1000),
      runtime: { from: { id: 'first', label: 'First' }, to: { id: 'second' } },
    },
    {
      at: new Date(2000),
      runtime: { from: { id: 'second', label: 'Second' }, to: { id: runtimeId } },
    },
  ],
}

useIdentity({
  authenticateToken: async (token) =>
    token === 'owner' || token === 'member'
      ? { user: { id: token === 'owner' ? ownerId : memberId } }
      : null,
  getTeamMembership: async (_caller, target) => (target === teamId ? { role: 'MEMBER' } : null),
  getTeamMembers: async () => [{ id: memberId, name: 'Member', email: 'member@example.test' }],
})
useAgentDb({ getReadableConversation: async () => conversation })
useRuntimeCatalog({
  requireRuntimeInstance: async (_team, id) => ({
    id,
    provider: 'codex',
    kind: 'external',
    status: 'active',
  }),
})
useRuntimeRegistry({ resolveTeamRuntimeEndpoints: async () => endpoints })
useConversationRuntimeMove({
  runtimeMoveComputerGap: async () => {
    checks++

    return {
      computer: { label: 'Destination', deviceId: 'mac' },
      needing: [memberId],
      canGrant: true,
    }
  },
  moveConversationRuntime: async (_conversation, target, userId, options) => {
    moves.push({ target, userId, grant: options?.grantComputerUse })

    return { runtimeId: target, runtimeLabel: 'Destination', agentRuntime: 'codex' }
  },
})

await import('./routes-conversation-move')
const { agent } = await import('./router')
const runtimeFiles = new Hono<{ Variables: TeamAuthVariables }>()

runtimeFiles.use('*', requireAuth, requireTeamMember())
registerRuntimeFileRoutes(runtimeFiles)
const api = new Hono()
  .route('/agent', agent)
  .route('/teams/:teamId', runtimeFiles)
  .onError(errorHandler)
const app = new Hono().route(
  '/_workspace',
  workspaceClient((request) => api.fetch(request)),
)

test('the workspace Move preview and commit require a verified Team and the Task owner', async () => {
  function request(actor: string, team: string, move = false) {
    const path = move ? 'runtime' : 'runtime-move'

    return app.request(
      `/_workspace/agent/conversations/task/${path}?teamId=${team}&runtimeId=${runtimeId}`,
      {
        headers: {
          'x-ngertiin-client': 'workspace',
          'content-type': 'application/json',
          cookie: `ngertiin_session=${actor}`,
        },
        ...(move
          ? { method: 'POST', body: JSON.stringify({ runtimeId, grantComputerUse: true }) }
          : {}),
      },
    )
  }
  for (const move of [false, true]) {
    expect((await request('member', teamId, move)).status).toBe(403)
    expect((await request('owner', otherTeam, move)).status).toBe(404)
  }
  expect(checks).toBe(0)
  expect(moves).toEqual([])
  const preview = await request('owner', teamId)

  expect(preview.status).toBe(200)
  expect(await preview.json()).toMatchObject({
    canGrant: true,
    losing: [{ id: memberId, name: 'Member' }],
  })
  const moved = await request('owner', teamId, true)

  expect(moved.status).toBe(200)
  expect(await moved.json()).toMatchObject({ runtimeId })
  expect(moves).toEqual([{ target: runtimeId, userId: ownerId, grant: true }])
})

test('an explicit cross-Computer Project destination cannot be supplied by a non-session token', async () => {
  const before = moves.length
  const response = await app.request(
    `/_workspace/agent/conversations/task/runtime?teamId=${teamId}`,
    {
      method: 'POST',
      headers: {
        'x-ngertiin-client': 'workspace',
        'content-type': 'application/json',
        cookie: 'ngertiin_session=owner',
      },
      body: JSON.stringify({
        runtimeId,
        projectMove: {
          operationId: '00000000-0000-4000-8000-000000000001',
          projectId: '00000000-0000-4000-8000-000000000002',
          selection: { mode: 'root' },
        },
      }),
    },
  )

  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({ error: { code: 'project_account_required' } })
  expect(moves).toHaveLength(before)
})

test('reopened file links use recorded message provenance across successive moves', async () => {
  const scope = { sessionId: 'task', userId: ownerId }

  memory
    .rows('agent_messages')
    .push(
      { ...scope, messageId: 'known', fileRuntimeId: 'first', createdAt: new Date(3000) },
      { ...scope, messageId: 'legacy-first', createdAt: new Date(500) },
      { ...scope, messageId: 'legacy-second', createdAt: new Date(1500) },
      { ...scope, messageId: 'new', fileRuntimeId: runtimeId, createdAt: new Date(1500) },
      { ...scope, sessionId: 'another-task', messageId: 'other', fileRuntimeId: 'hidden' },
    )
  const open = (messageId: string, actor = 'owner', team = teamId) =>
    app.request(
      `/_workspace/agent/conversations/task/file-source?teamId=${team}&messageId=${messageId}`,
      {
        headers: { 'x-ngertiin-client': 'workspace', cookie: `ngertiin_session=${actor}` },
      },
    )

  for (const [messageId, id, label] of [
    ['known', 'first', 'First'],
    ['legacy-first', 'first', 'First'],
    ['legacy-second', 'second', 'Second'],
    ['new', runtimeId, 'Next'],
  ]) {
    const response = await open(messageId!)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      runtimeId: id,
      runtimeLabel: label,
      title: 'Report',
      historical: id !== runtimeId,
    })
  }
  expect((await open('other')).status).toBe(404)
  expect((await open('known', 'member')).status).toBe(403)
  expect((await open('known', 'owner', otherTeam)).status).toBe(404)
})

test('an old file link reaches the original bytes when each runtime has the same path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ngertiin-file-source-'))
  const acquire = spyOn(controlRegistry, 'acquire').mockImplementation(
    async (_team, endpoint) =>
      ({
        runJob: async ({ stdin }: { stdin: string }) => {
          const { runner, params } = JSON.parse(stdin)
          const cwd = join(root, endpoint.runtimeId!)
          const child = Bun.spawn(['node', '--input-type=module', '-e', runner], {
            stdin: new Blob([JSON.stringify({ ...params, workspace: cwd })]),
            stdout: 'pipe',
            stderr: 'pipe',
          })
          const stdout = await new Response(child.stdout).text()

          expect(await child.exited).toBe(0)

          return { stdout }
        },
      }) as unknown as Awaited<ReturnType<typeof controlRegistry.acquire>>,
  )
  const jobs = spyOn(controlRegistry, 'runtimeJobs').mockReturnValue(['panel'])
  const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=owner' }

  try {
    for (const id of ['first', 'second']) {
      const cwd = join(root, id)

      await mkdir(cwd)
      await writeFile(join(cwd, 'report.txt'), `saved by ${id}`)
      memory
        .rows('agent_messages')
        .push({ sessionId: 'task', userId: ownerId, messageId: `file-${id}`, fileRuntimeId: id })
      const source = await app.request(
        `/_workspace/agent/conversations/task/file-source?teamId=${teamId}&messageId=file-${id}`,
        { headers },
      )

      expect(source.status).toBe(200)
      const { runtimeId: selected } = (await source.json()) as { runtimeId: string }
      const result = await app.request(
        `/_workspace/teams/${teamId}/agent-runtimes/${selected}/files/content?sessionId=task&path=%2Fworkspace%2Freport.txt`,
        { headers },
      )

      expect(result.status).toBe(200)
      const { data } = (await result.json()) as { data: string }

      expect(Buffer.from(data, 'base64').toString()).toBe(`saved by ${id}`)
    }
  } finally {
    acquire.mockRestore()
    jobs.mockRestore()
    await rm(root, { recursive: true, force: true })
  }
})
