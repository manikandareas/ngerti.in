import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const fixture = JSON.parse(await readFile(resolve(root, 'restore-ui-fixture.json'), 'utf8')) as {
  sessionId: string
  path: string
}

async function request(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const res = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  if (!res.headers.get('content-type')?.includes('json')) {
    await res.body?.cancel()

    return { status: res.status, data: null }
  }

  return { status: res.status, data: await res.json() }
}
async function ok(path: string, body?: unknown) {
  const result = await request(path, body)

  assert.equal(result.status, 200, JSON.stringify(result.data))

  return result.data
}
const account = await ok('/auth/me')
const user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const route = (id: string) => '/agent/conversations/' + id
const source = await ok(route(fixture.sessionId))

assert.equal(source.workspace.path, fixture.path)
// Test visible-text import from a real stored transcript, not a model provider.
const { connectDb, closeDb } = await import('../apps/server/src/lib/db')
const { appendTranscriptMessages } = await import('../apps/server/src/lib/agent/db')

await connectDb()
const assistantId = randomUUID()
const userId = randomUUID()

try {
  await appendTranscriptMessages({
    sessionId: source.sessionId,
    userId: user.id,
    teamId,
    title: source.title,
    firstMessage: '',
    preserveTitle: true,
    messages: [
      {
        id: assistantId,
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Fixture prior answer' },
          { type: 'reasoning', text: 'Not portable' },
        ],
      },
      { id: userId, role: 'user', parts: [{ type: 'text', text: 'Fixture later request' }] },
    ],
  })
} finally {
  await closeDb()
}
const sourceBefore = await ok(route(source.sessionId))
const forkRoute = route(source.sessionId) + '/project-workspace/fork'
const sameInput = { forkSessionId: randomUUID(), kind: 'fork', selection: { mode: 'same' } }
const same = await ok(forkRoute, sameInput)

assert.equal(same.workspace.workspaceId, source.workspace.workspaceId)
assert.equal(same.workspace.path, source.workspace.path)
assert.equal(same.context, 'portable')
assert.equal((await ok(forkRoute, sameInput)).sessionId, same.sessionId)
const detail = await ok(route(same.sessionId))

assert.equal(detail.projectFork.sourceSessionId, source.sessionId)
assert.equal(detail.projectFork.context, 'portable')
assert.equal(detail.projectFork.requestHash, undefined)
assert.equal(detail.projectFork.state, 'ready')
assert.equal(detail.messages.length, sourceBefore.messages.length)
assert.ok(
  detail.messages
    .find((message: { id: string }) => message.id === assistantId)
    .parts.every((part: { type: string }) => part.type === 'text'),
)
assert.equal((await request(forkRoute, { ...sameInput, kind: 'side-chat' })).status, 409)
const side = await ok(forkRoute, {
  forkSessionId: randomUUID(),
  kind: 'side-chat',
  selection: { mode: 'worktree' },
})

assert.notEqual(side.workspace.path, source.workspace.path)
assert.notEqual(side.workspace.workspaceId, source.workspace.workspaceId)
assert.equal((await ok(route(side.sessionId))).projectFork.kind, 'side-chat')
await assert.rejects(readFile(resolve(side.workspace.path, 'rewind.txt')), { code: 'ENOENT' })
await writeFile(resolve(side.workspace.path, 'side-only.txt'), 'side chat isolated')
await assert.rejects(readFile(resolve(source.workspace.path, 'side-only.txt')), { code: 'ENOENT' })
const existing = await ok(forkRoute, {
  forkSessionId: randomUUID(),
  kind: 'fork',
  selection: { mode: 'existing', path: side.workspace.path },
  beforeMessageId: userId,
})

assert.equal(existing.workspace.workspaceId, side.workspace.workspaceId)
const earlier = await ok(route(existing.sessionId))

assert.ok(!earlier.messages.some((message: { id: string }) => message.id === userId))
assert.ok(earlier.messages.some((message: { id: string }) => message.id === assistantId))
const sideDetail = await ok(route(side.sessionId))
const newMessage = {
  id: randomUUID(),
  role: 'user',
  parts: [{ type: 'text', text: 'Side chat only prompt fixture' }],
}

await ok('/agent/chat', {
  id: side.sessionId,
  streamId: randomUUID(),
  teamId,
  runtimeId: source.runtimeId,
  messages: [
    ...sideDetail.messages.map(
      ({ id, role, parts }: { id: string; role: string; parts: unknown[] }) => ({
        id,
        role,
        parts,
      }),
    ),
    newMessage,
  ],
})
let queued = false

for (let i = 0; i < 40; i++) {
  queued = (await ok(route(side.sessionId) + '/queue')).messages.some(
    (message: { id: string }) => message.id === newMessage.id,
  )
  if (queued) break
  await sleep(100)
}
assert.ok(queued, 'The offline provider must retain the side-chat prompt in its own queue')
assert.ok(
  !(await ok(route(source.sessionId) + '/queue')).messages.some(
    (message: { id: string }) => message.id === newMessage.id,
  ),
)
assert.equal(
  (await request(route(side.sessionId) + '/queue/' + newMessage.id, undefined, 'DELETE')).status,
  200,
)
assert.equal((await ok(route(source.sessionId))).messages.length, sourceBefore.messages.length)
assert.equal((await ok(route(source.sessionId))).workspace.path, source.workspace.path)
await writeFile(
  resolve(root, 'fork-ui-fixture.json'),
  JSON.stringify({
    sourceId: source.sessionId,
    sourcePath: source.workspace.path,
    projectId: source.workspace.projectId,
    sideId: side.sessionId,
  }),
)
console.log(
  'Actual API + Git: same/new/existing workspace forks, exact retry, portable text-only history cutoff, separate side conversation and files, preserved source passed. No model turn executed.',
)
