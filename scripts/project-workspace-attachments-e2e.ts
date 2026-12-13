// Actual upload/finalize against the disposable S3-compatible store, chat transcript,
// scoped Project API, Computer tunnel and Git checkout; provider is offline by design.
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFile, writeFile, symlink, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import { prepareAttachmentUpload } from './project-workspace-attachment-fixture'

const {
  root,
  teamId,
  request,
  ok,
  computer,
  runtimeId,
  projectPath,
  project,
  uploads,
  created,
  part,
} = await prepareAttachmentUpload()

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
