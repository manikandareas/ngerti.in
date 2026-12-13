// Real API, Mongo and Computer tunnel; capture fixtures are real Git snapshots,
// not model turns. Never run against a regular account or datastore.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const api = 'http://127.0.0.1:8342'
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()

async function request(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  if (!response.headers.get('content-type')?.includes('json')) {
    await response.body?.cancel()

    return { status: response.status, data: null }
  }

  return { status: response.status, data: await response.json() }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const result = await request(path, body, method)

  assert.equal(result.status, expected, path + ': ' + JSON.stringify(result.data))

  return result.data
}
const me = await ok('/auth/me')
const user = me.user ?? me

assert.equal(user.email, 'project-e2e@example.test')
const deviceId = 'project-e2e-mac'
const computer = { ownerId: user.id, deviceId }
const runtimeId = 'local_' + user.id + '_' + deviceId + '_codex'
const git = (path: string, ...args: string[]) =>
  execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trimEnd()
const conversation = (id: string) => '/agent/conversations/' + id
const workspace = (id: string) => conversation(id) + '/project-workspace'
const project = await ok(
  '/agent/projects/provision',
  {
    deviceId,
    rootPath: resolve(root, 'folders', 'advanced-' + randomUUID()),
    mode: 'clone',
    source: resolve(root, 'folders/demo'),
    operationId: randomUUID(),
  },
  'POST',
  201,
)
const projectRoute = '/agent/projects/' + project.id
let revision = project.revision
const settings = async (
  actions: {
    id: string
    name: string
    command: string
    runOnSetup?: boolean
    runOnSettle?: boolean
  }[],
) => {
  const result = await ok(
    projectRoute,
    { expectedRevision: revision, settings: { actions } },
    'PATCH',
  )

  revision = result.revision
}
const body = (
  selection: { mode: 'worktree' } | { mode: 'root' } | { mode: 'existing'; path: string } = {
    mode: 'worktree',
  },
) => ({
  id: randomUUID(),
  streamId: randomUUID(),
  teamId,
  runtimeId,
  workspace: { kind: 'folder', path: project.rootPath, projectId: project.id, selection },
  messages: [
    {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'Advanced project preparation fixture only' }],
    },
  ],
})

async function getTask(id: string) {
  return ok(conversation(id))
}
async function chatResult(input: unknown) {
  const deadline = Date.now() + 90_000

  do {
    const result = await request('/agent/chat', input)

    if (result.status !== 202 || result.data?.status !== 'preparing') return result
    await sleep(300)
  } while (Date.now() < deadline)
  throw new Error('Workspace preparation did not finish')
}
const launch = async (
  input:
    | ReturnType<typeof body>
    | (Omit<ReturnType<typeof body>, 'workspace'> & {
        workspace: { kind: string; path: string; scratch: true }
      }),
) => {
  const result = await chatResult(input)

  assert.equal(result.status, 200, JSON.stringify(result.data))
  const task = await getTask(input.id)

  assert.equal(task.workspace.state, 'ready')
  assert.equal(
    task.messages.filter((message: { role: string }) => message.role === 'user').length,
    1,
  )

  return task.workspace
}
const setup = {
  id: 'setup',
  name: 'Initialize fixture',
  command: "printf 'setup\\n' >> setup-count.txt",
  runOnSetup: true,
}
const manual = {
  id: 'manual',
  name: 'Print checkout',
  command: "pwd -P; printf 'manual\\n' >> manual-count.txt",
}
const settle = {
  id: 'settle',
  name: 'Settle fixture',
  command: "printf 'settle\\n' >> settled-count.txt",
  runOnSettle: true,
}

await mkdir(resolve(project.rootPath, '.ngertiin'), { recursive: true })
const configPath = resolve(project.rootPath, '.ngertiin/project.json')

await writeFile(configPath, JSON.stringify({ version: 1, actions: [setup, manual, settle] }))
const config = await ok(projectRoute + '/config')

assert.equal(config.settings.actions.length, 3)
assert.equal((await ok(projectRoute)).settings.actions, undefined)
await writeFile(
  configPath,
  JSON.stringify({ version: 1, actions: [setup, manual, settle], branchPrefix: 'fixture/' }),
)
assert.equal(
  (await request(projectRoute + '/config', { expectedRevision: revision, sha256: config.sha256 }))
    .status,
  409,
)
const nextConfig = await ok(projectRoute + '/config')

revision = (
  await ok(projectRoute + '/config', { expectedRevision: revision, sha256: nextConfig.sha256 })
).revision
const first = body()
const firstWorkspace = await launch(first)

assert.equal(await readFile(resolve(firstWorkspace.path, 'setup-count.txt'), 'utf8'), 'setup\n')
await launch(first)
assert.equal(await readFile(resolve(firstWorkspace.path, 'setup-count.txt'), 'utf8'), 'setup\n')
const actionId = randomUUID()
const action = await ok(workspace(first.id) + '/action', {
  actionId: 'manual',
  operationId: actionId,
})

assert.equal(action.status, 'succeeded')
assert.equal(action.output.trim(), firstWorkspace.path)
await ok(workspace(first.id) + '/action', { actionId: 'manual', operationId: actionId })
assert.equal(await readFile(resolve(firstWorkspace.path, 'manual-count.txt'), 'utf8'), 'manual\n')
const organized = await ok(
  conversation(first.id) + '/project-organization',
  { settled: true },
  'PATCH',
)

assert.equal(organized.projectOrganization.settlementStatus, 'ready')
await ok(conversation(first.id) + '/project-organization', { settled: true }, 'PATCH')
assert.equal(await readFile(resolve(firstWorkspace.path, 'settled-count.txt'), 'utf8'), 'settle\n')
console.log('Trusted config, setup and explicit action receipts, cwd, settle actions passed')

await settings([
  setup,
  { id: 'needs-file', name: 'Wait for marker', command: 'test -f ready.marker', runOnSetup: true },
])
const broken = body()

assert.equal((await chatResult(broken)).status, 409)
const brokenPrepare = await ok(workspace(broken.id) + '/preparation')

assert.equal(brokenPrepare.state, 'failed')
assert.equal(await readFile(resolve(brokenPrepare.path, 'setup-count.txt'), 'utf8'), 'setup\n')
await writeFile(resolve(brokenPrepare.path, 'ready.marker'), 'ready')
assert.equal((await ok(workspace(broken.id) + '/retry-preparation', undefined, 'POST')).retried, 1)
const recovered = await launch({ ...broken, streamId: randomUUID() })

assert.equal(recovered.path, brokenPrepare.path)
assert.equal(await readFile(resolve(recovered.path, 'setup-count.txt'), 'utf8'), 'setup\n')
assert.equal((await getTask(broken.id)).messages[0].id, broken.messages[0]!.id)
console.log('Setup failure and exact prompt retry passed')

await settings([
  {
    id: 'slow',
    name: 'Slow fixture',
    command: "sleep 3; printf 'once\\n' >> cancel-count.txt",
    runOnSetup: true,
  },
])
const cancel = body()
const preparing = request('/agent/chat', cancel)
let progress

for (let i = 0; i < 40; i++) {
  await sleep(150)
  const result = await request(workspace(cancel.id) + '/preparation')

  if (
    result.status === 200 &&
    result.data?.setupProgress?.current === 'Slow fixture' &&
    result.data?.setupOperation?.hostState === 'running'
  ) {
    progress = result.data
    break
  }
}
assert.ok(progress, 'Setup must report progress before cancellation')
assert.equal((await request('/agent/chat/' + cancel.streamId + '/abort', {}, 'POST')).status, 200)
let cancelled = await preparing

if (cancelled.status === 202) cancelled = await request('/agent/chat', cancel)
assert.equal(cancelled.status, 409, JSON.stringify(cancelled.data))
assert.equal(cancelled.data.error.code, 'project_preparation_cancelled')
assert.equal((await getTask(cancel.id)).workspace.state, 'cancelled')
for (let i = 0; i < 40; i++) {
  const current = await ok(workspace(cancel.id) + '/preparation')

  if (current.setupOperation?.cancelled) break
  await sleep(250)
}
assert.equal((await ok(workspace(cancel.id) + '/preparation')).setupOperation?.cancelled, true)
assert.equal((await ok(workspace(cancel.id) + '/retry-preparation', undefined, 'POST')).retried, 1)
const retried = await launch({ ...cancel, streamId: randomUUID() })

assert.equal(await readFile(resolve(retried.path, 'cancel-count.txt'), 'utf8'), 'once\n')
console.log(
  'Preparation cancellation prevents native admission and retries without duplicate setup',
)

const scratch = { ...body(), workspace: { kind: 'folder', path: '/', scratch: true as const } }
const folder = await launch(scratch)

assert.ok(folder.path.startsWith(resolve(root, 'host-home/.ngertiin/task-scratch') + '/'))
await writeFile(resolve(folder.path, 'scratch.txt'), 'scratch content')
const promoted = await ok(workspace(scratch.id) + '/promote', { name: 'Promoted fixture' })

assert.equal(promoted.workspace.path, folder.path)
assert.equal(promoted.project.rootPath, folder.path)
assert.equal(
  await readFile(resolve(promoted.workspace.path, 'scratch.txt'), 'utf8'),
  'scratch content',
)
assert.equal(
  (await ok(workspace(scratch.id) + '/promote', { name: 'Promoted fixture' })).project.id,
  promoted.project.id,
)
console.log('Scratch creation and promotion preserve Task and files')

// Simulate capture at the lifecycle seam using real snapshots, then exercise
// public restore preview/confirm against the actual host. No provider involved.
await settings([])
const isolated = body()
const isolatedWorkspace = await launch(isolated)
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { parseSnapshot, snapshotCommand } =
  await import('../apps/server/src/lib/agent/projects/snapshots')

await connectDb()
try {
  const runId = randomUUID().replaceAll('-', '').repeat(2)
  const path = isolatedWorkspace.path
  const capture = (stage: 'start' | 'end') =>
    parseSnapshot(
      execFileSync(
        'sh',
        ['-c', snapshotCommand(path, `refs/ngertiin/checkpoints/${runId}/${stage}`)],
        { encoding: 'utf8' },
      ),
    )

  await writeFile(resolve(path, 'rewind.txt'), 'before')
  const baseline = capture('start')

  await writeFile(resolve(path, 'rewind.txt'), 'after')
  await writeFile(resolve(path, 'new.txt'), 'new')
  const end = capture('end')
  const now = new Date()
  const checkout = {
    sessionId: isolated.id,
    runtimeId,
    projectId: project.id,
    workspaceId: isolatedWorkspace.workspaceId,
    path,
    repositoryRoot: path,
    computer,
  }

  await db()
    .collection('agent_project_runs')
    .insertOne({
      _id: runId,
      ownerId: user.id,
      teamId,
      sessionId: isolated.id,
      streamId: randomUUID(),
      checkout,
      state: 'ready',
      baseline,
      end,
      createdAt: now,
      updatedAt: now,
    } as never)
  const source = { source: 'run', runId, stage: 'start' }
  const preview = await ok(workspace(isolated.id) + '/restore-preview', source)

  assert.ok(preview.files.some((file: { path: string }) => file.path === 'rewind.txt'))
  assert.ok(preview.files.some((file: { path: string }) => file.path === 'new.txt'))
  await writeFile(resolve(path, 'rewind.txt'), 'after preview')
  const stale = await request(workspace(isolated.id) + '/restore', { restoreId: preview.restoreId })

  assert.equal(stale.status, 409, JSON.stringify(stale.data))
  assert.equal(stale.data.error.code, 'project_restore_stale')
  assert.equal(await readFile(resolve(path, 'rewind.txt'), 'utf8'), 'after preview')
  const fresh = await ok(workspace(isolated.id) + '/restore-preview', source)

  await launch(body({ mode: 'existing', path }))
  const shared = await request(workspace(isolated.id) + '/restore', { restoreId: fresh.restoreId })

  assert.equal(shared.status, 409, JSON.stringify(shared.data))
  assert.equal(shared.data.error.code, 'project_checkout_shared')
  assert.equal(await readFile(resolve(path, 'rewind.txt'), 'utf8'), 'after preview')
  // Use a second unshared Task for success; historical run association cannot
  // be moved between tasks by an API request.
  const clean = body()
  const cleanWorkspace = await launch(clean)
  const cleanPath = cleanWorkspace.path
  const cleanRunId = randomUUID().replaceAll('-', '').repeat(2)
  const cleanCapture = (stage: 'start' | 'end') =>
    parseSnapshot(
      execFileSync(
        'sh',
        ['-c', snapshotCommand(cleanPath, `refs/ngertiin/checkpoints/${cleanRunId}/${stage}`)],
        { encoding: 'utf8' },
      ),
    )

  await writeFile(resolve(cleanPath, 'rewind.txt'), 'before')
  const cleanBaseline = cleanCapture('start')

  await writeFile(resolve(cleanPath, 'rewind.txt'), 'after')
  await writeFile(resolve(cleanPath, 'new.txt'), 'new')
  const cleanEnd = cleanCapture('end')

  await db()
    .collection('agent_project_runs')
    .insertOne({
      _id: cleanRunId,
      ownerId: user.id,
      teamId,
      sessionId: clean.id,
      streamId: randomUUID(),
      checkout: {
        ...checkout,
        sessionId: clean.id,
        path: cleanPath,
        repositoryRoot: cleanPath,
        workspaceId: cleanWorkspace.workspaceId,
      },
      state: 'ready',
      baseline: cleanBaseline,
      end: cleanEnd,
      createdAt: now,
      updatedAt: now,
    } as never)
  const head = git(cleanPath, 'rev-parse', 'HEAD')
  const restore = await ok(workspace(clean.id) + '/restore-preview', {
    source: 'run',
    runId: cleanRunId,
    stage: 'start',
  })

  await ok(workspace(clean.id) + '/restore', { restoreId: restore.restoreId })
  await ok(workspace(clean.id) + '/restore', { restoreId: restore.restoreId })
  assert.equal(await readFile(resolve(cleanPath, 'rewind.txt'), 'utf8'), 'before')
  await assert.rejects(readFile(resolve(cleanPath, 'new.txt')), { code: 'ENOENT' })
  assert.equal(git(cleanPath, 'rev-parse', 'HEAD'), head)
  const undo = await ok(workspace(clean.id) + '/restore-preview', {
    source: 'backup',
    restoreId: restore.restoreId,
  })

  await ok(workspace(clean.id) + '/restore', { restoreId: undo.restoreId })
  assert.equal(await readFile(resolve(cleanPath, 'rewind.txt'), 'utf8'), 'after')
  assert.equal(await readFile(resolve(cleanPath, 'new.txt'), 'utf8'), 'new')
  await writeFile(
    resolve(root, 'restore-ui-fixture.json'),
    JSON.stringify({ sessionId: clean.id, runId: cleanRunId, path: cleanPath }),
  )
  console.log(
    'Real restore API: stale preview and shared checkout refusal, exact restoration, same-ID retry and recovery checkpoint undo passed',
  )
} finally {
  await closeDb()
}
