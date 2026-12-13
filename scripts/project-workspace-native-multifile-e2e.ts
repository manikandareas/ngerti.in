// Actual authenticated native protocol/Redis/Mongo/Computer/Git lifecycle. The
// fixture performs deterministic file changes, not real model inference.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve('.dev/project-workspace-e2e'),
  token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return {
    status: r.status,
    data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text(),
  }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data).slice(0, 800))

  return r.data
}
const account = await ok('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const deviceId = 'project-e2e-native',
  runtimeId = `local_${user.id}_${deviceId}`
const folder = resolve(root, 'folders', 'native-multifile-' + randomUUID())

await mkdir(folder, { recursive: true })
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()

git(folder, 'init', '-q', '-b', 'main')
git(folder, 'config', 'user.name', 'Project E2E')
git(folder, 'config', 'user.email', 'project-e2e@example.test')
await writeFile(resolve(folder, 'base.txt'), 'original base\n')
git(folder, 'add', 'base.txt')
git(folder, 'commit', '-qm', 'initial')
const sourceHead = git(folder, 'rev-parse', 'HEAD')
const project = await ok(
  '/agent/projects',
  { deviceId, rootPath: folder, name: 'Native multifile ' + randomUUID().slice(0, 8) },
  'POST',
  201,
)
const id = randomUUID(),
  streamId = randomUUID(),
  messageId = randomUUID(),
  route = '/agent/conversations/' + id,
  w = route + '/project-workspace'
const chat = await request('/agent/chat', {
  id,
  streamId,
  teamId,
  runtimeId,
  agentRuntime: 'claude-code',
  workspace: {
    kind: 'folder',
    projectId: project.id,
    path: folder,
    selection: { mode: 'worktree' },
  },
  messages: [
    { id: messageId, role: 'user', parts: [{ type: 'text', text: 'multi file commit fixture' }] },
  ],
})

assert.equal(chat.status, 200)
assert.ok(String(chat.data).includes('Fixture interactive result.'), String(chat.data).slice(-1000))
const task = await ok(route),
  cwd = task.workspace.path

assert.ok(cwd.startsWith(resolve(root, 'native-host-home/.ngertiin/project-worktrees') + '/'))
const run = async (stream: string) => {
  const end = Date.now() + 80000

  do {
    const rows = await ok(w + '/runs'),
      row = rows.find((r: any) => r.streamId === stream)

    if (row?.state === 'ready') return row
    await Bun.sleep(250)
  } while (Date.now() < end)
  throw new Error('Checkpoint never settled')
}
const first = await run(streamId)
const diff = await ok(w + '/diff?mode=run&runId=' + first.id)

assert.deepEqual(diff.files.map((x: any) => x.path).sort(), [
  'base.txt',
  'src/committed.ts',
  'src/staged.ts',
  'src/untracked.bin',
])
assert.equal(diff.files.find((x: any) => x.path === 'src/untracked.bin').binary, true)
const patch = async (runId: string, path: string) =>
  ok(w + '/diff?' + new URLSearchParams({ mode: 'run', runId, path }))

assert.ok((await patch(first.id, 'base.txt')).patch.includes('-original base'))
assert.ok(
  (await patch(first.id, 'src/committed.ts')).patch.includes('+export const committed = true'),
)
assert.ok((await patch(first.id, 'src/staged.ts')).patch.includes('+export const staged = 2'))
assert.equal(git(cwd, 'show', 'HEAD:src/committed.ts'), 'export const committed = true')
assert.equal(git(cwd, 'show', ':src/staged.ts'), 'export const staged = 1')
assert.equal(git(cwd, 'diff', '--cached', '--name-only'), 'src/staged.ts')
assert.deepEqual(git(cwd, 'diff', '--name-only').split('\n').sort(), ['base.txt', 'src/staged.ts'])
assert.deepEqual(await readFile(resolve(cwd, 'src/untracked.bin')), Buffer.from([0, 255, 3, 4]))
assert.equal(git(folder, 'rev-parse', 'HEAD'), sourceHead)
assert.equal(await readFile(resolve(folder, 'base.txt'), 'utf8'), 'original base\n')
assert.equal(await stat(resolve(folder, 'src')).catch(() => null), null)
const secondStream = randomUUID(),
  secondMessage = randomUUID()
const second = await request('/agent/chat', {
  id,
  streamId: secondStream,
  teamId,
  runtimeId,
  agentRuntime: 'claude-code',
  messages: [
    {
      id: secondMessage,
      role: 'user',
      parts: [{ type: 'text', text: 'Second independent fixture turn' }],
    },
  ],
})

assert.equal(second.status, 200)
assert.ok(
  String(second.data).includes('Fixture interactive result.'),
  String(second.data).slice(-1000),
)
const secondRun = await run(secondStream)

assert.deepEqual(
  (await ok(w + '/diff?mode=run&runId=' + secondRun.id)).files.map((x: any) => x.path),
  ['interactive.txt'],
)
assert.ok(
  (await patch(first.id, 'src/committed.ts')).patch.includes('+export const committed = true'),
)
assert.equal(git(cwd, 'show', ':src/staged.ts'), 'export const staged = 1')
const after = await ok(route)

assert.equal(after.messages.filter((m: any) => m.role === 'user' && m.id === messageId).length, 1)
assert.equal(
  after.messages.filter((m: any) => m.role === 'user' && m.id === secondMessage).length,
  1,
)
await writeFile(
  resolve(root, 'native-multifile-ui-fixture.json'),
  JSON.stringify({ sessionId: id, firstRun: first.id, secondRun: secondRun.id, cwd }),
)
console.log(
  'Actual ACP lifecycle over Redis: one Run committed one file, staged then modified another, deleted a tracked file and added binary; exact four-file diff and real user index/HEAD retained. Follow-up Run had a distinct one-file diff; source checkout/history preserved. Deterministic protocol fixture, no model.',
)
