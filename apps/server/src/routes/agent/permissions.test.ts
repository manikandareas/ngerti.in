import { beforeEach, expect, setSystemTime, test } from 'bun:test'
import { Hono } from 'hono'

import { registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLiveTurn } from '@/lib/test/doubles/live-turn'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { registerPermissions } from './permissions'

import type { PendingPermission } from './permissions'
import type { AuthVariables } from '@/middleware/auth'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let memory = portabilityDb()
let input: Record<string, unknown>
let signedIn: string | undefined
let viewer: string

useFakeRuntimeRequests()
useRedis({ withRedis: async () => null })
useDb({ db: () => memory })
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useLiveTurn({
  getLiveTurn: async () => ({
    startedAt: null,
    updatedAt: null,
    parts: [{ type: 'tool', id: 'call-1', name: 'Bash', input }],
  }),
})

const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', viewer)
  if (signedIn) c.set('sessionId', signedIn)
  await next()
})
registerPermissions(app)
app.onError(errorHandler)

const base = `/conversations/chat/permissions`
const list = async () => app.request(`${base}?teamId=${teamId}`)
const listed = async () =>
  ((await (await list()).json()) as { permissions: PendingPermission[] }).permissions
const answer = (waitId: string, decision: string) =>
  app.request(`${base}/${waitId}?teamId=${teamId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ decision }),
  })
const ask = () =>
  registerPreviewWait({ userId, sessionId: 'chat', kind: 'agent-permission', ref: 'call-1' })

beforeEach(async () => {
  memory = portabilityDb()
  input = { command: 'npm run migrate' }
  signedIn = 'session'
  viewer = userId
  await memory.collection('agent_conversations').insertOne({ sessionId: 'chat', userId, teamId })
})

test('the owner sees the command and answers it once', async () => {
  const { waitId } = await ask()
  const permissions = await listed()

  expect((await list()).headers.get('Cache-Control')).toBe('no-store')
  expect(permissions).toMatchObject([
    { waitId, kind: 'execute', title: 'Bash', command: 'npm run migrate' },
  ])
  expect(Date.parse(permissions[0]!.expiresAt)).toBeGreaterThan(Date.now())
  expect((await answer(waitId, 'approved')).status).toBe(200)
  expect((await answer(waitId, 'rejected')).status).toBe(409)
  expect(await listed()).toEqual([])
})

test('a command is no longer available at its displayed deadline, even before cleanup', async () => {
  const wait = await registerPreviewWait({
    userId,
    sessionId: 'chat',
    kind: 'agent-permission',
    ref: 'call-1',
    expiresAt: Date.now() + 480_000,
  })
  const [shown] = await listed()

  expect(Date.parse(shown!.expiresAt)).toBe(wait.expiresAt!)
  try {
    setSystemTime(new Date(shown!.expiresAt))
    expect(await listed()).toEqual([])
    expect((await answer(wait.waitId, 'approved')).status).toBe(409)
  } finally {
    setSystemTime()
  }
})

test('a command without a stored deadline honors the two-minute fallback shown to the app', async () => {
  const wait = await ask()

  try {
    setSystemTime(new Date(wait.createdAt + 120_000))
    expect(await listed()).toEqual([])
    expect((await answer(wait.waitId, 'rejected')).status).toBe(409)
  } finally {
    setSystemTime()
  }
})

test('someone else, or a token without a session, gets nothing', async () => {
  const { waitId } = await ask()

  viewer = 'cccccccccccccccccccccccc'
  expect((await answer(waitId, 'approved')).status).toBe(404)
  viewer = userId
  signedIn = undefined
  expect((await answer(waitId, 'approved')).status).toBe(403)
})

test('a wait that is not a command stays in the chat', async () => {
  const { waitId } = await registerPreviewWait({
    userId,
    sessionId: 'chat',
    kind: 'authorization-rule',
    ref: 'rule',
  })

  expect(await listed()).toEqual([])
  expect((await answer(waitId, 'approved')).status).toBe(409)
})

test('a long command is cut and says so', async () => {
  input = { command: 'x'.repeat(5_000) }
  await ask()
  const permissions = await listed()

  expect(permissions[0]!.command).toHaveLength(4_000)
  expect(permissions[0]!.truncated).toBe(true)
})

test('a call with no input has no command', async () => {
  input = {}
  await ask()
  const permissions = await listed()

  expect(permissions[0]!).toMatchObject({ kind: 'other' })
  expect(permissions[0]!.command).toBeUndefined()
})

const answerControl = (waitId: string) =>
  app.request(`${base}/${waitId}?teamId=${teamId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ liveControl: true, decision: 'approved' }),
  })

test('live computer control is a single owner response distinct from command or parked waits', async () => {
  const { waitId } = await registerPreviewWait({
    userId,
    sessionId: 'chat',
    kind: 'authorization-rule',
    liveControl: true,
    waitId: `ngertiin-${crypto.randomUUID()}`,
    expiresAt: Date.now() + 30_000,
  })
  const command = await ask()
  const parked = await registerPreviewWait({
    userId,
    sessionId: 'chat',
    kind: 'authorization-rule',
  })

  expect((await answer(waitId, 'approved')).status).toBe(409)
  expect((await answerControl(command.waitId)).status).toBe(409)
  expect((await answerControl(parked.waitId)).status).toBe(409)
  viewer = 'other'
  expect((await answerControl(waitId)).status).toBe(404)
  viewer = userId
  signedIn = undefined
  expect((await answerControl(waitId)).status).toBe(403)
  signedIn = 'session'
  expect((await answerControl(waitId)).status).toBe(200)
  expect((await answerControl(waitId)).status).toBe(409)
})
