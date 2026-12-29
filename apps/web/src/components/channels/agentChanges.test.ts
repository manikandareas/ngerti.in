import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applyChange, pushed, refreshSentPost } from './agentChanges.ts'

const { createQueryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')

test('a change reads that chat again; a reconnect reads every chat of the team again', async () => {
  const client = createQueryClient()
  const keys = [
    queryKeys.channel('t', 'a'),
    queryKeys.channel('t', 'b'),
    queryKeys.channel('u', 'a'),
  ]

  for (const key of keys) client.setQueryData(key, { revision: 'r' })
  const stale = () => keys.map((key) => client.getQueryState(key)?.isInvalidated === true)

  applyChange(client, { teamId: 't', sessionId: 'a' })
  assert.deepEqual(stale(), [true, false, false], 'only the chat that changed')
  applyChange(client, { teamId: 't', sessionId: null })
  assert.deepEqual(stale(), [true, true, false], 'every chat of that team, no other')
  client.clear()
})

test("a Bot's change reads every chat it is a member of again", () => {
  const client = createQueryClient()
  const withBot = queryKeys.channel('t', 'with-bot')
  const without = queryKeys.channel('t', 'without')

  client.setQueryData(withBot, { revision: 'r', agents: [{ sessionId: 'bot' }] })
  client.setQueryData(without, { revision: 'r', agents: [{ sessionId: 'other' }] })
  applyChange(client, { teamId: 't', sessionId: 'bot' })
  assert.equal(client.getQueryState(withBot)?.isInvalidated, true, 'its name and face show there')
  assert.equal(client.getQueryState(without)?.isInvalidated, false)
  client.clear()
})

test('a work hint refreshes the correct card across pages, and a reconnect refreshes only its team', () => {
  const client = createQueryClient()
  const keys = [
    queryKeys.linkedWork('team', 'dm'),
    queryKeys.linkedWork('team', 'another'),
    queryKeys.linkedWork('other', 'dm'),
  ]
  const seed = () =>
    keys.forEach((key, i) =>
      client.setQueryData(key, {
        pages: [{ items: [] }, { items: [{ sessionId: i === 1 ? 'sibling' : 'child' }] }],
      }),
    )
  const stale = () => keys.map((key) => client.getQueryState(key)?.isInvalidated === true)

  seed()
  applyChange(client, { teamId: 'team', sessionId: 'child' })
  assert.deepEqual(stale(), [true, false, false])
  seed()
  applyChange(client, { teamId: 'team', sessionId: 'another' })
  assert.deepEqual(stale(), [false, true, false])
  applyChange(client, { teamId: 'team', sessionId: null })
  assert.deepEqual(stale(), [true, true, false])
  client.clear()
})

test('a status hint updates work without reloading the transcript or sidebar', () => {
  const client = createQueryClient()
  const keys = [
    queryKeys.linkedWork('t', 'a'),
    queryKeys.channel('t', 'a'),
    queryKeys.agentSessions('t'),
  ]

  for (const key of keys) client.setQueryData(key, {})
  applyChange(client, { teamId: 't', sessionId: 'a', workOnly: true })
  assert.deepEqual(
    keys.map((key) => client.getQueryState(key)?.isInvalidated),
    [true, false, false],
  )
  client.clear()
})

test('a read receipt refreshes the sidebar without a chat or work request', () => {
  const client = createQueryClient()
  const keys = [
    queryKeys.linkedWork('t', 'a'),
    queryKeys.channel('t', 'a'),
    queryKeys.agentSessions('t'),
  ]

  for (const key of keys) client.setQueryData(key, {})
  applyChange(client, { teamId: 't', sessionId: 'a', listingChanged: true, listingOnly: true })
  assert.deepEqual(
    keys.map((key) => client.getQueryState(key)?.isInvalidated),
    [false, false, true],
  )
  client.clear()
})

test('an in-flight transcript can confirm a sent post without a second full read', async () => {
  const client = createQueryClient()
  const queryKey = queryKeys.channel('t', 'chat')
  const gate = Promise.withResolvers<void>()
  let refreshes = 0
  const refresh = () => {
    refreshes++
  }
  const load = client.query({
    queryKey,
    queryFn: async () => {
      await gate.promise

      return { detail: { messages: [{ id: 'first' }], pendingPosts: [{ id: 'queued' }] } }
    },
  })
  const check = (id: string) => refreshSentPost(client, 't', 'chat', id, refresh)
  const first = check('first')

  gate.resolve()
  await Promise.all([load, first])
  await check('queued')
  assert.equal(refreshes, 0)
  await check('missing')
  assert.equal(refreshes, 1)
  client.clear()
})

test('a burst during a read schedules just one fresh read', async () => {
  const { QueryObserver } = await import('@tanstack/react-query')
  const client = createQueryClient()
  const key = queryKeys.linkedWork('t', 'active')
  let release!: () => void
  const gate = new Promise<void>((done) => {
    release = done
  })
  let reads = 0
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: async () => {
      reads++
      await gate

      return { pages: [] }
    },
  })
  const dispose = observer.subscribe(() => {})

  try {
    for (let i = 0; i < 20; i++) applyChange(client, { teamId: 't', sessionId: 'active' })
    assert.equal(reads, 1)
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(reads, 2)
  } finally {
    dispose()
    client.clear()
  }
})

test('being told again that the push is up reads nothing again', () => {
  const client = createQueryClient()
  const key = queryKeys.channel('again', 'a')

  applyChange(client, { teamId: 'again', sessionId: null, connected: true })
  client.setQueryData(key, { revision: 'r' })
  applyChange(client, { teamId: 'again', sessionId: null, connected: true })
  assert.equal(client.getQueryState(key)?.isInvalidated, false, 'a view that asks to follow later')
  applyChange(client, { teamId: 'again', sessionId: null, connected: false })
  assert.equal(client.getQueryState(key)?.isInvalidated, true, 'going down reads it again')
  client.clear()
})

test('a team polls until its stream is up, and again while it is down', () => {
  const client = createQueryClient()

  assert.equal(
    pushed('down'),
    false,
    'before the first connect (an error, a blocked stream, an old backend)',
  )
  applyChange(client, { teamId: 'down', sessionId: null, connected: true })
  assert.equal(pushed('down'), true, 'up: no poll')
  applyChange(client, { teamId: 'down', sessionId: 'a' })
  assert.equal(pushed('down'), true, 'a change keeps it up')
  applyChange(client, { teamId: 'down', sessionId: null, connected: false })
  assert.equal(pushed('down'), false, 'down: polls again')
  assert.equal(pushed('never'), false, 'a team whose stream never came up polls')
  client.clear()
})

test('project and task metadata hints invalidate only the appropriate scoped views', () => {
  const client = createQueryClient()
  const registry = queryKeys.projects('project-team'),
    other = queryKeys.projects('other-team')
  const sidebar = queryKeys.agentSessions('project-team')
  const action = ['project-action-settings', 'project-team', 'id']
  const workspace = ['project-workspace', 'project-team', 'task', 'files']
  const otherTask = ['project-workspace', 'project-team', 'other', 'files']
  const attachment = ['project-workspace', 'project-team', 'task', 'attachment-import', 'op']
  const keys = [registry, other, sidebar, action, workspace, otherTask, attachment]

  for (const key of keys) client.setQueryData(key, {})
  const stale = () => keys.map((key) => client.getQueryState(key)?.isInvalidated === true)

  applyChange(client, { teamId: 'project-team', sessionId: 'task', listingChanged: true })
  assert.deepEqual(stale(), [false, false, true, false, false, false, false])
  client.setQueryData(sidebar, {})
  applyChange(client, { teamId: 'project-team', sessionId: null, projectRegistry: true })
  assert.deepEqual(stale(), [true, false, false, true, false, false, false])
  applyChange(client, { teamId: 'project-team', sessionId: 'task', workspaceChanged: true })
  assert.deepEqual(stale(), [true, false, true, true, true, false, false])
  applyChange(client, { teamId: 'project-team', sessionId: null, connected: true })
  assert.deepEqual(stale(), [true, false, true, true, true, true, false])
  client.clear()
})
