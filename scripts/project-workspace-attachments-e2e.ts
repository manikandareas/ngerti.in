// Actual upload/finalize against the disposable S3-compatible store, chat transcript,
// scoped Project API, Computer tunnel and Git checkout; provider is offline by design.
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, symlink, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<{ status: number; data: any }> => {
  const response = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  if (!response.headers.get('content-type')?.includes('json')) {
    await response.body?.cancel()

    return { status: response.status, data: null }
  }
  const data = await response.json()

  if (response.status === 202 && method === 'POST' && path.endsWith('/attachment')) {
    await Bun.sleep(400)

    return request(path, body, method)
  }

  return { status: response.status, data }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data))

  return r.data
}
const account = await ok('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const computer = { ownerId: user.id, deviceId: 'project-e2e-move-one' }
const runtimeId = `local_${user.id}_${computer.deviceId}_codex`
const projectPath = resolve(root, 'folders', 'attachment-' + randomUUID())

await mkdir(resolve(projectPath, 'assets'), { recursive: true })
const git = (...args: string[]) =>
  execFileSync('git', ['-C', projectPath, ...args], { encoding: 'utf8' }).trimEnd()

git('init', '-q', '-b', 'main')
git('config', 'user.name', 'Project E2E')
git('config', 'user.email', 'project-e2e@example.test')
await writeFile(resolve(projectPath, 'README.md'), 'preserve root\n')
await writeFile(resolve(projectPath, 'assets/.keep'), '')
git('add', '-A')
git('commit', '-qm', 'initial')
const project = await ok(
  '/agent/projects',
  {
    deviceId: computer.deviceId,
    rootPath: projectPath,
    name: 'Attachment E2E ' + randomUUID().slice(0, 8),
  },
  'POST',
  201,
)
const transferPath = '/teams/' + teamId + '/file-transfers'
const uploads = [
  {
    fileName: 'notes.txt',
    bytes: Buffer.from('project attachment content\n'),
    contentType: 'text/plain',
  },
  {
    fileName: 'sample.bin',
    bytes: Buffer.from([0, 255, 128, 64, 0, 13]),
    contentType: 'application/octet-stream',
  },
]
const created = await ok(
  transferPath,
  {
    direction: 'upload',
    files: uploads.map((file) => ({
      fileName: file.fileName,
      size: file.bytes.length,
      contentType: file.contentType,
    })),
  },
  'POST',
  201,
)

for (const source of uploads) {
  const item = created.files.find((file: { fileName: string }) => file.fileName === source.fileName)

  assert.ok(
    item.uploadUrl.startsWith('http://127.0.0.1:32778/'),
    'fixture must not upload to an external store',
  )
  const put = await fetch(item.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': source.contentType },
    body: source.bytes,
  })

  assert.equal(put.status, 200, 'fixture signed PUT')
}
const finalized = await ok(transferPath + '/' + created.groupId + '/finalize', {})

assert.equal(finalized.status, 'ready')
const part = {
  type: 'transfer-upload',
  groupId: created.groupId,
  status: 'ready',
  files: finalized.files.map((file: any) => ({
    fileName: file.fileName,
    size: file.size,
    status: 'ready',
  })),
}
const sessionId = randomUUID(),
  messageId = randomUUID()
const route = '/agent/conversations/' + sessionId,
  w = route + '/project-workspace'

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
      parts: [{ type: 'text', text: 'Attachment E2E fixture only.' }, part],
    },
  ],
})
let task: any

for (let attempts = 0; attempts < 100; attempts++) {
  task = await ok(route)
  const queue = await ok(route + '/queue')

  for (const message of queue.messages)
    if (message.mine) await ok(route + '/queue/' + message.id, undefined, 'DELETE')
  if (
    task.workspace?.state === 'ready' &&
    !task.activeRun &&
    !queue.messages.some((m: { mine: boolean }) => !m.mine)
  )
    break
  await Bun.sleep(500)
}
assert.equal(task.workspace.state, 'ready')
assert.ok(!task.activeRun)
const path = task.workspace.path,
  workspaceId = task.workspace.workspaceId

assert.ok(path.startsWith(resolve(root, 'move-host-home/.ngertiin/project-worktrees') + '/'))
const expectedWorkspace = { path, workspaceId, computer }
const source = { messageId, groupId: created.groupId }
const metadata = await ok(w + '/attachment?' + new URLSearchParams(source))

assert.equal(metadata.files.length, 2)
assert.ok(metadata.files.every((file: any) => file.status === 'ready' && !('downloadUrl' in file)))
assert.equal(
  (await request(w + '/attachment?' + new URLSearchParams({ ...source, messageId: randomUUID() })))
    .status,
  404,
)
const binaryId = metadata.files.find((f: any) => f.fileName === 'sample.bin').id
const textId = metadata.files.find((f: any) => f.fileName === 'notes.txt').id
const base = { ...source, expectedWorkspace, fileId: binaryId }
const importFile = (target: string, changes: Record<string, unknown> = {}) =>
  request(w + '/attachment', { ...base, operationId: randomUUID(), path: target, ...changes })

assert.equal(
  (
    await importFile('file.bin', {
      expectedWorkspace: {
        ...expectedWorkspace,
        computer: { ...computer, deviceId: 'project-e2e-move-two' },
      },
    })
  ).status,
  409,
)
assert.equal(
  (await importFile('file.bin', { fileId: randomBytes(12).toString('hex') })).status,
  404,
)
assert.equal((await importFile('../escape.bin')).status, 400)
assert.equal((await importFile('.git/config')).status, 400)
const conflict = await importFile('README.md')

assert.equal(conflict.status, 409)
assert.equal(conflict.data.error.code, 'project_file_changed')
assert.equal(await readFile(resolve(path, 'README.md'), 'utf8'), 'preserve root\n')
await symlink(projectPath, resolve(path, 'outside'))
const symlinkRefusal = await importFile('outside/escape.bin')

assert.equal(symlinkRefusal.status, 403)
assert.equal(
  await stat(resolve(projectPath, 'escape.bin')).then(
    () => true,
    () => false,
  ),
  false,
)
const attempt = { ...base, operationId: randomUUID(), path: 'assets/sample.bin' }
const result = await ok(w + '/attachment', attempt)

assert.equal(result.revision, createHash('sha256').update(uploads[1].bytes).digest('hex'))
assert.deepEqual(await readFile(resolve(path, 'assets/sample.bin')), uploads[1].bytes)
assert.equal(
  await stat(resolve(projectPath, 'assets/sample.bin')).then(
    () => true,
    () => false,
  ),
  false,
)
assert.deepEqual(await ok(w + '/attachment', attempt), result)
assert.equal(
  (await request(w + '/attachment', { ...attempt, path: 'assets/other.bin' })).status,
  409,
)
const another = await ok(w + '/attachment', {
  ...base,
  operationId: randomUUID(),
  fileId: textId,
  path: 'assets/api-note.txt',
})

assert.equal(another.size, uploads[0].bytes.length)
assert.deepEqual(await readFile(resolve(path, 'assets/api-note.txt')), uploads[0].bytes)
// A confirmed receipt can be recovered even after transfer TTL, without downloading again.
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { parseObjectId } = await import('../apps/server/src/lib/objectid')

await connectDb()
try {
  const group = db().collection('file_transfer_groups')
  const filter = {
    _id: parseObjectId(created.groupId, 'groupId'),
    teamId: parseObjectId(teamId, 'teamId'),
  }
  const prior = await group.findOne(filter)

  assert.ok(prior?.expiresAt instanceof Date)
  // Temporarily expire only the disposable fixture group, then restore the record for the browser flow.
  await group.updateOne(filter, { $set: { expiresAt: new Date(Date.now() - 1) } })
  try {
    assert.deepEqual(await ok(w + '/attachment', attempt), result)
  } finally {
    await group.replaceOne(filter, prior, { upsert: true })
  }
} finally {
  await closeDb()
}
// A non-managed root workspace keeps the Project UUID as its workspace identity.
const rootSessionId = randomUUID(),
  rootMessageId = randomUUID()
const rootRoute = '/agent/conversations/' + rootSessionId

await ok('/agent/chat', {
  id: rootSessionId,
  streamId: randomUUID(),
  teamId,
  runtimeId,
  workspace: {
    kind: 'folder',
    projectId: project.id,
    path: projectPath,
    selection: { mode: 'root' },
  },
  messages: [
    {
      id: rootMessageId,
      role: 'user',
      parts: [{ type: 'text', text: 'Root attachment E2E fixture only.' }, part],
    },
  ],
})
let rootTask: any

for (let attempts = 0; attempts < 100; attempts++) {
  rootTask = await ok(rootRoute)
  const queue = await ok(rootRoute + '/queue')

  for (const message of queue.messages)
    if (message.mine) await ok(rootRoute + '/queue/' + message.id, undefined, 'DELETE')
  if (
    rootTask.workspace?.state === 'ready' &&
    !rootTask.activeRun &&
    !queue.messages.some((m: { mine: boolean }) => !m.mine)
  )
    break
  await Bun.sleep(500)
}
assert.equal(rootTask.workspace.workspaceId, project.id)
assert.equal(rootTask.workspace.path, projectPath)
await ok(rootRoute + '/project-workspace/attachment', {
  ...source,
  messageId: rootMessageId,
  expectedWorkspace: { path: projectPath, workspaceId: project.id, computer },
  fileId: textId,
  operationId: randomUUID(),
  path: 'root-note.txt',
})
assert.deepEqual(await readFile(resolve(projectPath, 'root-note.txt')), uploads[0].bytes)
assert.equal(
  await stat(resolve(path, 'root-note.txt')).then(
    () => true,
    () => false,
  ),
  false,
)
await writeFile(
  resolve(root, 'attachment-ui-fixture.json'),
  JSON.stringify({
    sessionId,
    messageId,
    path,
    projectPath,
    groupId: created.groupId,
    initialText: uploads[0].bytes.toString(),
  }),
)
console.log(
  'Actual API, MinIO, MongoDB and Git: scoped upload/attachment import, binary content/hash, path/Computer/overwrite protections, exact operation replay and independent checkout passed.',
)
