// Actual server, private Computer tunnel, MongoDB, Git and MinIO through a
// loopback-only throttled storage proxy. Test account and disposable folders only.
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const response = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null

  if (!data) await response.body?.cancel()

  return { status: response.status, data }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data).slice(0, 900))

  return r.data
}
const eventual = async <T>(fn: () => Promise<T>, done: (v: T) => boolean, timeout = 120000) => {
  const deadline = Date.now() + timeout
  let result: T

  do {
    result = await fn()
    if (done(result)) return result
    await Bun.sleep(700)
  } while (Date.now() < deadline)
  throw new Error('Timed out: ' + JSON.stringify(result!).slice(0, 900))
}
const account = await ok('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const computer = { ownerId: user.id, deviceId: 'project-e2e-move-one' }
const runtimeId = `local_${user.id}_${computer.deviceId}_codex`
const fixturePath = resolve(root, 'slow-attachment-ui-fixture.json')
const route = (sid: string) => '/agent/conversations/' + sid
const workspace = (sid: string) => route(sid) + '/project-workspace'
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  )
const mode = process.argv.at(-1)

if (mode === 'start') {
  const projectPath = resolve(root, 'folders', 'slow-attachment-' + randomUUID())

  await mkdir(resolve(projectPath, 'assets'), { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', projectPath, ...args], { encoding: 'utf8' })

  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Project E2E')
  git('config', 'user.email', 'project-e2e@example.test')
  await writeFile(resolve(projectPath, 'assets/.keep'), '')
  git('add', '-A')
  git('commit', '-qm', 'fixture')
  const project = await ok(
    '/agent/projects',
    {
      deviceId: computer.deviceId,
      rootPath: projectPath,
      name: 'Slow attachment E2E ' + randomUUID().slice(0, 8),
    },
    'POST',
    201,
  )
  const bytes = randomBytes(6 * 1024 * 1024)
  const transferPath = '/teams/' + teamId + '/file-transfers'
  const created = await ok(
    transferPath,
    {
      direction: 'upload',
      files: [
        { fileName: 'large.bin', size: bytes.length, contentType: 'application/octet-stream' },
      ],
    },
    'POST',
    201,
  )
  const item = created.files[0]

  assert.ok(item.uploadUrl.startsWith('http://127.0.0.1:32779/'), 'must use loopback fixture proxy')
  assert.equal(
    (
      await fetch(item.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: bytes,
      })
    ).status,
    200,
  )
  const finalized = await ok(transferPath + '/' + created.groupId + '/finalize', {})

  assert.equal(finalized.status, 'ready')
  const sessionId = randomUUID(),
    messageId = randomUUID()

  await ok('/agent/chat', {
    id: sessionId,
    streamId: randomUUID(),
    teamId,
    runtimeId,
    workspace: {
      kind: 'folder',
      projectId: project.id,
      path: projectPath,
      selection: { mode: 'worktree' },
    },
    messages: [
      {
        id: messageId,
        role: 'user',
        parts: [
          { type: 'text', text: 'Slow transfer fixture.' },
          {
            type: 'transfer-upload',
            groupId: created.groupId,
            status: 'ready',
            files: [{ fileName: 'large.bin', size: bytes.length, status: 'ready' }],
          },
        ],
      },
    ],
  })
  const task = await eventual(
    async () => {
      const task = await ok(route(sessionId))
      const queue = await ok(route(sessionId) + '/queue')

      for (const m of queue.messages)
        if (m.mine) await ok(route(sessionId) + '/queue/' + m.id, undefined, 'DELETE')

      return task
    },
    (t) => t.workspace?.state === 'ready' && !t.activeRun,
  )
  const cwd = task.workspace.path

  assert.ok(cwd.startsWith(resolve(root, 'move-host-home/.ngertiin/project-worktrees') + '/'))
  const source = { messageId, groupId: created.groupId }
  const metadata = await ok(workspace(sessionId) + '/attachment?' + new URLSearchParams(source))
  const attempt = {
    ...source,
    fileId: metadata.files[0].id,
    operationId: randomUUID(),
    path: 'assets/large-api.bin',
    expectedWorkspace: { path: cwd, workspaceId: task.workspace.workspaceId, computer },
  }
  const started = Date.now()
  const pending = await ok(workspace(sessionId) + '/attachment', attempt, 'POST', 202)

  assert.equal(pending.pending, true)
  assert.equal(pending.operation.operationId, attempt.operationId)
  assert.ok(Date.now() - started < 10000)
  assert.equal(await exists(resolve(cwd, attempt.path)), false)
  assert.deepEqual(await readdir(resolve(cwd, 'assets')), ['.keep'])
  assert.equal(
    (
      await request(workspace(sessionId) + '/file', {
        operationId: randomUUID(),
        path: 'blocked.txt',
        expectedRevision: null,
        text: 'blocked',
      })
    ).status,
    409,
  )
  await writeFile(
    fixturePath,
    JSON.stringify({
      sessionId,
      messageId,
      projectPath,
      cwd,
      attempt,
      size: bytes.length,
      revision: hash(bytes),
    }),
  )
  console.log(
    'Large actual signed download launched asynchronously; no partial file visible and concurrent checkout write refused. Restart fixture backend now.',
  )
} else if (mode === 'finish') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))
  const attempt = {
    operationId: randomUUID(),
    path: 'after-transfer.txt',
    expectedRevision: null,
    text: 'after transfer',
  }

  // No import receipt polling: a fresh mutation must reconcile the abandoned lease itself.
  await eventual(
    async () => {
      const r = await request(workspace(f.sessionId) + '/file', attempt)

      assert.ok(r.status === 200 || r.status === 409, JSON.stringify(r.data))

      return r
    },
    (r) => r.status === 200,
    150000,
  )
  assert.equal(hash(await readFile(resolve(f.cwd, f.attempt.path))), f.revision)
  assert.equal(await readFile(resolve(f.cwd, attempt.path), 'utf8'), attempt.text)
  assert.equal(await exists(resolve(f.projectPath, f.attempt.path)), false)
  const result = await ok(workspace(f.sessionId) + '/attachment', f.attempt)

  assert.deepEqual(result, { size: f.size, revision: f.revision })
  assert.deepEqual(await ok(workspace(f.sessionId) + '/attachment', f.attempt), result)
  assert.equal(
    (
      await request(workspace(f.sessionId) + '/attachment', {
        ...f.attempt,
        path: 'assets/wrong.bin',
      })
    ).status,
    409,
  )
  assert.equal(await exists(resolve(f.cwd, 'assets/wrong.bin')), false)
  const operation = await ok('/agent/projects/operations/' + f.attempt.operationId)

  assert.equal(operation.status, 'succeeded')
  assert.equal(operation.background, true)
  console.log(
    'After actual backend restart, one detached object read completed, original hash and receipt survived, another mutation released the abandoned lease without polling, and replay did not overwrite or redirect.',
  )
} else throw new Error('Use start or finish')
