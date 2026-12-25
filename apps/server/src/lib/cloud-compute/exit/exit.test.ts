import { beforeEach, expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useStorage } from '@/lib/test/doubles/storage'
import { cloudExitRoutes } from '@/routes/teams/cloud-exit'

import { openExport } from './archive'
import { scheduleDeletion } from './deletion'
import { add, clear, collection, rows } from './fixture.test-support'
import { planExport } from './scope'

import type { Row } from './fixture.test-support'
import type { ExportRecord } from './store'
import type { Transaction } from '@/lib/billing/storage'
import type { TeamAuthVariables } from '@/middleware/auth'

const team = new ObjectId()
const owner = new ObjectId()
const login = new ObjectId()
const teamId = team.toHexString()
const userId = owner.toHexString()
const joinedAt = new Date(Date.now() - 86_400_000)
const soon = new Date(Date.now() + 600_000)
const seat = { teamId, userId, joinedAt }
const bytes = (text: string) => new TextEncoder().encode(text)
let openFile: () => ReadableStream<Uint8Array>

useDb({ db: () => ({ collection }) })
useStorage({
  getStorageProvider: () => ({
    id: 's3',
    bucket: 'b',
    region: 'r',
    openDownload: () => Promise.resolve({ body: openFile() }),
  }),
})

const chat = (sessionId: string, patch: Row = {}) => {
  add('agent_conversations', {
    sessionId,
    teamId,
    userId,
    title: sessionId,
    generalAccess: 'none',
    createdAt: joinedAt,
    ...patch,
  })
}
const say = (sessionId: string, parts: unknown[], patch: Row = {}) => {
  add('agent_messages', {
    sessionId,
    userId,
    role: 'user',
    parts,
    createdAt: new Date(),
    ...patch,
  })
}
const text = (value: string) => ({ type: 'text', text: value })
const from = (type: string, id: string) => ({
  metadata: {
    version: 1,
    sender: { type, id, displayName: 'Sender' },
    source: type === 'user' ? 'ngertiin' : 'agent.thread',
    ...(type === 'agent' ? { sourceSessionId: id } : {}),
    sentAt: new Date().toISOString(),
  },
})

function upload(fileName: string, patch: Row = {}) {
  const _id = new ObjectId()
  const itemId = new ObjectId()

  add('file_transfer_groups', {
    _id,
    teamId: team,
    userId,
    status: 'ready',
    createdAt: new Date(),
    expiresAt: soon,
    ...patch,
  })
  add('file_transfer_items', {
    _id: itemId,
    groupId: _id,
    teamId: team,
    fileName,
    declaredSize: 4,
    status: 'ready',
    storageProvider: 's3',
    bucket: 'b',
    region: 'r',
    objectKey: `transfers/${teamId}/${_id.toHexString()}/${itemId.toHexString()}`,
  })

  return _id.toHexString()
}

const record = (): ExportRecord => ({
  ...seat,
  _id: 'export',
  sessionId: login.toHexString(),
  conversations: 0,
  files: 0,
  bytes: 0,
  omitted: { conversations: 0, files: 0 },
  createdAt: new Date(),
  expiresAt: soon,
})

beforeEach(() => {
  for (const key of Object.keys(rows)) rows[key] = []
  config.cloud.enabled = true
  openFile = () => new Response(bytes('data')).body!
  add('teams', { _id: team, name: 'T', members: [{ userId: owner, joinedAt }] })
  add('users', { _id: owner })
  add('user_sessions', { _id: login, userId, expiresAt: soon })
  add('cloud_private_exports', record())
})

const names = async () =>
  (await planExport(seat)).files.map(({ item }) => item.fileName).sort((x, y) => x.localeCompare(y))

test('only private conversations and the owner’s unshared, current files are planned', async () => {
  chat('private')
  chat('team', { generalAccess: 'view' })
  chat('legacy', { generalAccess: undefined })
  chat('invited', { participantIds: ['someone'] })
  chat('foreign', { userId: 'someone' })
  chat('dm', { kind: 'channel', agentSessionIds: ['private'] })
  chat('mixed', { kind: 'channel', agentSessionIds: ['private', 'foreign'] })
  chat('group', { kind: 'channel', userId: 'someone' })
  upload('kept.txt', { sessionId: 'private' })
  upload('team.txt', { sessionId: 'team' })
  upload('expired.txt', { sessionId: 'private', expiresAt: joinedAt })
  upload('old-membership.txt', { sessionId: 'private', createdAt: new Date(0) })
  upload('someone.txt', { sessionId: 'private', userId: 'someone' })
  upload('unreferenced.txt')
  const posted = upload('posted.txt', { sessionId: 'private' })
  const named = upload('named.txt')

  say('group', [{ type: 'transfer-download', groupId: posted }], { userId: 'someone' })
  say('dm', [{ type: 'transfer-upload', groupId: named }], from('user', userId))
  const plan = await planExport(seat)

  expect(
    plan.scope.conversations.map((row) => row.sessionId).sort((x, y) => x.localeCompare(y)),
  ).toEqual(['dm', 'private'])
  expect(await names()).toEqual(['kept.txt', 'named.txt'])
})

test('the archive holds readable work and real files, without prompts or tool output', async () => {
  chat('private', { title: '../Plan: A' })
  chat('dm', { kind: 'channel', agentSessionIds: ['private'] })
  upload('../../report.txt', { sessionId: 'private' })
  say('private', [text('My question'), { type: 'image', url: 'data:image/png;base64,AQID' }])
  say(
    'private',
    [
      text('The answer'),
      { type: 'tool', toolName: 'bash', input: { command: 'SECRET_COMMAND' }, output: 'SECRET' },
      {
        type: 'tool',
        toolName: 'render_artifact',
        input: { title: 'Page', kind: 'html', content: '<p>hi</p>' },
      },
    ],
    { role: 'assistant' },
  )
  say('private', [text('SECRET_HANDOFF')], from('agent', 'private'))
  say('private', [text('SECRET_NOTICE')], from('system', 'ngertiin'))
  say('dm', [text('Bot reply')], from('agent', 'private'))
  say('dm', [text('SECRET_REMOVED_MEMBER')], from('user', 'someone'))
  const zip = unzipSync(
    new Uint8Array(
      await new Response(await openExport(record(), new AbortController().signal)).arrayBuffer(),
    ),
  )
  const paths = Object.keys(zip)
  const all = Object.values(zip)
    .map((data) => strFromU8(data))
    .join('\n')

  expect(paths.some((path) => path.split('/').includes('..'))).toBe(false)
  expect(strFromU8(zip['files/report.txt']!)).toBe('data')
  expect(strFromU8(zip[paths.find((path) => path.endsWith('Page.html'))!]!)).toBe('<p>hi</p>')
  expect([...zip[paths.find((path) => path.endsWith('.png'))!]!]).toEqual([1, 2, 3])
  for (const kept of ['My question', 'The answer', 'Bot reply']) expect(all).toContain(kept)
  expect(all).not.toContain('SECRET')
})

test.each([
  ['sign-out', () => clear('user_sessions')],
  ['revocation', () => clear('cloud_private_exports')],
  ['removal', () => clear('teams')],
] as const)('%s refuses a new download and stops one in progress', async (_name, revoke) => {
  chat('private')
  upload('large.bin', { sessionId: 'private' })
  const large = 4 * 1024 * 1024

  rows.file_transfer_items![0]!.declaredSize = large
  openFile = () =>
    new ReadableStream({
      start(controller) {
        for (let n = 0; n < 4; n++) controller.enqueue(new Uint8Array(large / 4))
        controller.close()
      },
    })
  const { signal } = new AbortController()
  const reader = (await openExport(record(), signal)).getReader()

  await reader.read()
  await revoke()
  await expect(
    (async () => {
      while (!(await reader.read()).done);
    })(),
  ).rejects.toThrow('unavailable')
  await expect(openExport(record(), signal)).rejects.toThrow('unavailable')
})

test('a deletion stops work, revokes exports and leaves the disk to the worker', async () => {
  const now = new Date()
  const tx = { now, session: undefined } as unknown as Transaction
  const machine = { ...seat, _id: 'box', generation: 7, live: true }

  add('cloud_allocations', { ...machine, state: 'running', desired: 'running' })
  add('cloud_intervals', { allocationId: 'box', open: true, cutoff: soon })
  add('cloud_operations', { _id: 'op', allocationId: 'box', state: 'queued' })
  const stale = { computerId: 'box', generation: 6 }

  await expect(scheduleDeletion(tx, seat, stale)).rejects.toThrow('unavailable')
  expect(rows.cloud_private_exports).toHaveLength(1)
  await scheduleDeletion(tx, seat, { computerId: 'box', generation: 7 })
  expect(rows.cloud_allocations?.[0]).toMatchObject({
    live: true,
    desired: 'paused',
    state: 'pausing',
    cleanupAfter: now,
    retentionUntil: now,
  })
  expect(rows.cloud_outbox).toMatchObject([{ kind: 'pause', target: 'box', generation: 7 }])
  expect(rows.cloud_operations?.[0]?.state).toBe('cancel_requested')
  expect(rows.cloud_private_exports).toHaveLength(0)
  Object.assign(rows.cloud_allocations![0]!, { desired: 'deleted', state: 'cleanup_pending' })
  await scheduleDeletion({ ...tx, now: soon }, seat, { computerId: 'box', generation: 7 })
  expect(rows.cloud_allocations?.[0]?.cleanupAfter).toEqual(now)
})

test('exports and deletions need a session verified recently, even without two-factor', async () => {
  let sessionId: string | undefined = login.toHexString()
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', userId)
    if (sessionId) c.set('sessionId', sessionId)
    await next()
  })
  app.route('/', cloudExitRoutes)
  app.onError((error, c) => c.text(error instanceof AppError ? error.code : error.message, 500))
  const post = async (path: string, body: object) => {
    const response = await app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    return response.text()
  }
  const deletion = {
    resource: 'computer',
    computerId: crypto.randomUUID(),
    generation: 1,
    confirmation: 'DELETE',
  }

  Object.assign(rows.user_sessions?.[0] ?? {}, { createdAt: joinedAt })
  expect(await post('/exports', { scope: 'private_conversations' })).toBe('reauth_required')
  expect(await post('/deletions', deletion)).toBe('reauth_required')
  sessionId = undefined
  expect(await post('/exports', { scope: 'private_conversations' })).toBe('not_found')
  expect(await post('/deletions', deletion)).toBe('not_found')
  const download = await app.request('/exports/export/download')

  expect(await download.text()).toBe('not_found')
})
