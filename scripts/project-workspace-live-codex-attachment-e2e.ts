// Actual Codex consumption of a chat upload and a later workspace-file reference.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve('.dev/project-workspace-e2e')
const info = JSON.parse(await readFile(resolve(root, 'live-codex-mac-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const call = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  expected = 200,
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(300000),
  })
  const d = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()

  if (r.status === 202 && path.endsWith('/attachment')) {
    await Bun.sleep(400)

    return call(path, body, method, expected)
  }
  assert.equal(r.status, expected, JSON.stringify(d).slice(-800))

  return d
}
const account = await call('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const p = await call('/agent/projects/' + info.project.id),
  runtimeId = `local_${user.id}_project-e2e-codex-mac_codex`
const first = 'UPLOAD_' + randomBytes(10).toString('hex'),
  second = 'WORKSPACE_' + randomBytes(10).toString('hex')
const bytes = Buffer.from(first + '\n'),
  transfer = '/teams/' + teamId + '/file-transfers'
const upload = await call(
  transfer,
  {
    direction: 'upload',
    files: [{ fileName: 'notes.txt', size: bytes.length, contentType: 'text/plain' }],
  },
  'POST',
  201,
)

assert.ok(upload.files[0].uploadUrl.startsWith('http://127.0.0.1:32778/'))
assert.equal(
  (
    await fetch(upload.files[0].uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'text/plain' },
      body: bytes,
    })
  ).status,
  200,
)
const ready = await call(transfer + '/' + upload.groupId + '/finalize', {})

assert.equal(ready.status, 'ready')
const part = {
  type: 'transfer-upload',
  groupId: upload.groupId,
  status: 'ready',
  files: ready.files.map((f: any) => ({ fileName: f.fileName, size: f.size, status: 'ready' })),
}
const id = randomUUID(),
  messageId = randomUUID(),
  route = '/agent/conversations/' + id,
  w = route + '/project-workspace'
const ask = async (streamId: string, msg: any, expected: string, initial = false) => {
  console.log('Live attachment/reference turn:', id, streamId)
  await call('/agent/chat', {
    id,
    streamId,
    teamId,
    runtimeId,
    agentRuntime: 'codex',
    ...(initial
      ? {
          initialSessionConfig: { model: 'gpt-6.1-sol', effort: 'low', fast: 'off' },
          workspace: {
            kind: 'folder',
            projectId: p.id,
            path: p.rootPath,
            selection: { mode: 'worktree' },
          },
        }
      : {}),
    messages: [msg],
  })
  let task, run

  for (let i = 0; i < 160; i++) {
    task = await call(route)
    run = (await call(w + '/runs')).find((r: any) => r.streamId === streamId)
    const index = task.messages.findIndex((m: any) => m.id === msg.id)

    if (
      run?.state === 'ready' &&
      index >= 0 &&
      task.messages
        .slice(index + 1)
        .some(
          (m: any) =>
            m.role === 'assistant' &&
            m.parts.some((x: any) => x.type === 'text' && x.text.includes(expected)),
        )
    )
      break
    await Bun.sleep(400)
  }
  assert.equal(run?.state, 'ready')
  const index = task.messages.findIndex((m: any) => m.id === msg.id)

  assert.ok(
    task.messages
      .slice(index + 1)
      .some(
        (m: any) =>
          m.role === 'assistant' &&
          m.parts.some((x: any) => x.type === 'text' && x.text.includes(expected)),
      ),
  )

  return { task, run }
}
const initial = await ask(
  randomUUID(),
  {
    id: messageId,
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'Authorized test upload notes.txt. Open only this supplied attachment, read its one line and reply with that exact line. Do not modify any files or access other locations.',
      },
      part,
    ],
  },
  first,
  true,
)
const cwd = initial.task.workspace.path

assert.ok(
  cwd.startsWith(resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/'),
)
console.log('Actual native model read the uploaded random marker never present in user text.')
const metadata = await call(
  w + '/attachment?' + new URLSearchParams({ messageId, groupId: upload.groupId }),
)
const file = metadata.files.find((f: any) => f.fileName === 'notes.txt')

assert.ok(file)
const expectedWorkspace = {
  path: cwd,
  workspaceId: initial.task.workspace.workspaceId,
  computer: initial.task.workspace.computer,
}
const saved = await call(w + '/attachment', {
  messageId,
  groupId: upload.groupId,
  fileId: file.id,
  operationId: randomUUID(),
  expectedWorkspace,
  path: 'reference.txt',
})

assert.equal(await readFile(resolve(cwd, 'reference.txt'), 'utf8'), first + '\n')
await call(w + '/file', {
  operationId: randomUUID(),
  path: 'reference.txt',
  expectedRevision: saved.revision,
  expectedWorkspace,
  text: second + '\n',
})
const next = await ask(
  randomUUID(),
  {
    id: randomUUID(),
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'Read the current workspace file "reference.txt" now; its content changed since the previous prompt. Create only attachment-proof.txt with exactly its current one line plus newline. Reply with the exact current line. No personal files, network or other locations.',
      },
    ],
  },
  second,
)

assert.equal(await readFile(resolve(cwd, 'attachment-proof.txt'), 'utf8'), second + '\n')
assert.deepEqual(
  (await call(w + '/diff?mode=run&runId=' + next.run.id)).files.map((f: any) => f.path),
  ['attachment-proof.txt'],
)
assert.equal(
  await readFile(resolve(p.rootPath, 'attachment-proof.txt'), 'utf8').catch(() => null),
  null,
)
console.log(
  'Actual native model read newly imported and revised workspace file; exact new random marker, independent Run patch and source-root isolation confirmed.',
)
