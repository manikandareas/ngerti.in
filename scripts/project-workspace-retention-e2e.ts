// Actual authenticated API, Mongo, Git and Computer tunnel. All repos are isolated fixtures.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises'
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
) => {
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
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data))

  return r.data
}
const account = await ok('/auth/me')
const user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const scope = { ownerId: user.id, teamId },
  computer = { ownerId: user.id, deviceId: 'project-e2e-mac' },
  runtimeId = `local_${user.id}_project-e2e-mac_codex`
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
const route = (id: string) => '/agent/conversations/' + id
const w = (id: string) => route(id) + '/project-workspace'

async function fixture(folders: string[]) {
  const projectRoot = resolve(root, 'folders', 'retention-' + randomUUID())

  for (const relative of folders) {
    const dir = resolve(projectRoot, relative)

    await mkdir(dir, { recursive: true })
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.name', 'Project E2E')
    git(dir, 'config', 'user.email', 'project-e2e@example.test')
    await writeFile(resolve(dir, 'file.txt'), 'base\n')
    await writeFile(resolve(dir, '.gitignore'), 'ignored.txt\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'root')
  }
  let project = await ok(
    '/agent/projects',
    { deviceId: computer.deviceId, rootPath: projectRoot, name: 'Retention E2E ' + Date.now() },
    'POST',
    201,
  )
  const p = '/agent/projects/' + project.id

  if (folders[0])
    project = await ok(
      p,
      { expectedRevision: project.revision, settings: { repositoryFolders: folders } },
      'PATCH',
    )
  const launch = async (selection: unknown) => {
    const id = randomUUID()
    const input = {
      id,
      streamId: randomUUID(),
      teamId,
      runtimeId,
      workspace: { kind: 'folder', path: projectRoot, projectId: project.id, selection },
      messages: [
        { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Retention fixture' }] },
      ],
    }

    await ok('/agent/chat', input)
    const detail = await ok(route(id))

    assert.equal(detail.workspace.state, 'ready')
    if (detail.workspace.path !== projectRoot)
      assert.ok(
        detail.workspace.path.startsWith(
          resolve(root, 'host-home/.ngertiin/project-worktrees') + '/',
        ),
      )

    return { id, input, ...detail.workspace }
  }

  return { projectRoot, project, p, launch }
}
const one = await fixture([''])
const task = await one.launch({ mode: 'worktree' })
const protection = await one.launch({ mode: 'root' })

assert.equal((await ok(w(protection.id) + '/retention')).managed, false)
assert.equal((await request(w(protection.id) + '/retention-preview')).status, 409)
assert.equal((await request(w(task.id) + '/retention-preview')).status, 409)
await ok(route(task.id) + '/project-organization', { settled: true }, 'PATCH')
await writeFile(resolve(task.path, 'ignored.txt'), 'precious')
assert.equal((await ok(w(task.id) + '/retention-preview')).eligible, false)
assert.equal(await readFile(resolve(task.path, 'ignored.txt'), 'utf8'), 'precious')
await rm(resolve(task.path, 'ignored.txt'))
const initial = await ok(w(task.id) + '/retention-preview')

assert.equal(initial.eligible, true)
await writeFile(resolve(task.path, 'untracked.txt'), 'precious')
assert.equal(
  (await request(w(task.id) + '/retention', { action: 'remove', preview: initial.preview })).status,
  409,
)
assert.equal(await readFile(resolve(task.path, 'untracked.txt'), 'utf8'), 'precious')
await rm(resolve(task.path, 'untracked.txt'))
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { beginCheckoutRun } = await import('../apps/server/src/lib/agent/projects/project-runs')
const { drainAgentProducers } = await import('../apps/server/src/lib/agent/producer-drain')
const { snapshotCommand, parseSnapshot } =
  await import('../apps/server/src/lib/agent/projects/snapshots')
const { cleanupRetainedWorkspaces } =
  await import('../apps/server/src/lib/agent/projects/retention')

await connectDb()
try {
  const checkout = {
    sessionId: task.id,
    runtimeId,
    projectId: one.project.id,
    workspaceId: task.workspaceId,
    path: task.path,
    repositoryRoot: task.path,
    computer,
  }
  const capture = async (_scope: unknown, _computer: unknown, path: string, ref: string) =>
    parseSnapshot(execFileSync('sh', ['-c', snapshotCommand(path, ref)], { encoding: 'utf8' }))
  const run = await beginCheckoutRun(scope, checkout, randomUUID(), undefined, capture)

  assert.equal(
    (await request(w(task.id) + '/retention', { action: 'remove', preview: initial.preview }))
      .status,
    409,
  )
  await run.beforePrompt()
  await writeFile(resolve(task.path, 'file.txt'), 'changed\n')
  await run.finished({})
  assert.equal(await drainAgentProducers(10000), true)
  const runs = await ok(w(task.id) + '/runs')
  const runId = runs.find((r: { state: string }) => r.state === 'ready').id

  git(task.path, 'add', 'file.txt')
  git(task.path, 'commit', '-qm', 'merged fixture edit')
  assert.equal((await ok(w(task.id) + '/retention-preview')).eligible, false)
  const branch = git(task.path, 'branch', '--show-current')

  git(one.projectRoot, 'merge', '--ff-only', branch)
  const preview = await ok(w(task.id) + '/retention-preview')

  assert.equal(preview.eligible, true)
  const terminalId = randomUUID()

  await db()
    .collection('agent_project_terminals')
    .insertOne({ _id: terminalId, ...scope, checkout, state: 'open' } as never)
  assert.equal(
    (await request(w(task.id) + '/retention', { action: 'remove', preview: preview.preview }))
      .status,
    409,
  )
  await db()
    .collection('agent_project_terminals')
    .deleteOne({ _id: terminalId } as never)
  assert.equal(
    (await ok(w(task.id) + '/retention', { action: 'remove', preview: preview.preview })).state,
    'removed',
  )
  assert.equal(await stat(task.path).catch(() => null), null)
  assert.equal(
    git(one.projectRoot, 'rev-parse', 'refs/heads/' + branch),
    preview.repositories[0].commit,
  )
  assert.equal(git(one.projectRoot, 'branch', '--show-current'), 'main')
  assert.equal((await request(w(task.id) + '/files?path=')).status, 409)
  const detach = await request(
    route(task.id) + '/project-organization',
    { projectId: null },
    'PATCH',
  )

  assert.equal(detach.status, 409)
  assert.equal(detach.data.error.code, 'project_workspace_retained')
  const refused = await request('/agent/chat', {
    ...task.input,
    streamId: randomUUID(),
    messages: [
      { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'must not dispatch' }] },
    ],
  })

  assert.equal(refused.status, 409)
  assert.equal(refused.data.error.code, 'project_workspace_retained')
  assert.ok(
    (await ok(w(task.id) + '/diff?mode=run&runId=' + runId)).files.some(
      (f: { path: string }) => f.path === 'file.txt',
    ),
  )
  assert.ok(
    (await ok(w(task.id) + '/diff?mode=run&runId=' + runId + '&path=file.txt')).patch.includes(
      '+changed',
    ),
  )
  // Simulate losing the backend response after the host receipt was recorded.
  const ws = db().collection('agent_project_workspaces')
  const wi = { _id: task.workspaceId, ...scope } as never
  const record = await ws.findOne(wi)
  const operationId = record!.retention.operationId

  await ws.updateOne(wi, { $set: { 'retention.state': 'removing' } })
  await db()
    .collection('agent_project_operations')
    .updateOne({ ...scope, operationId }, { $set: { status: 'unknown' } })
  assert.equal((await ok(w(task.id) + '/retention', { action: 'reconcile' })).state, 'removed')
  assert.equal(await stat(task.path).catch(() => null), null)
  assert.equal((await ok(w(task.id) + '/retention', { action: 'recreate' })).state, 'ready')
  assert.equal(await readFile(resolve(task.path, 'file.txt'), 'utf8'), 'changed\n')
  assert.equal((await ok(route(task.id))).messages[0].id, task.input.messages[0].id)
  console.log(
    'Single worktree: active/root/dirty/ignored/unmerged/terminal/lease protection, real removal, preserved branch, historical diff, receipt reconciliation and recreation passed.',
  )
  // Create a shared managed worktree; cleanup must not remove any shared checkout.
  const shared = await one.launch({ mode: 'worktree' })
  const reference = await one.launch({ mode: 'existing', path: shared.path })

  assert.equal(reference.workspaceId, shared.workspaceId)
  await ok(route(shared.id) + '/project-organization', { settled: true }, 'PATCH')
  const result = await request(w(shared.id) + '/retention-preview')

  assert.equal(result.status, 409)
  assert.equal(result.data.error.code, 'project_checkout_shared')
  assert.ok(await stat(shared.path))
  // Automatic rule should not touch active/unsettled or non-opted-in projects.
  const auto = await one.launch({ mode: 'worktree' })

  await ok(route(auto.id) + '/project-organization', { settled: true }, 'PATCH')
  const old = new Date(Date.now() - 3 * 86_400_000)

  await db()
    .collection('agent_conversations')
    .updateOne(
      { sessionId: auto.id, teamId, userId: user.id },
      { $set: { lastActiveAt: old, 'projectOrganization.settledAt': old } },
    )
  // Sweep is called via a direct seam in an isolated process; actual Computer
  // connection belongs to API server, so test its selection via direct host
  // and let the API server's hourly sweep handle live tunnel in production.
  await cleanupRetainedWorkspaces()
  assert.ok(await stat(auto.path))
  const latestProject = await ok(one.p)

  await ok(
    one.p,
    { expectedRevision: latestProject.revision, settings: { cleanupDays: 2 } },
    'PATCH',
  )
  await writeFile(
    resolve(root, 'retention-auto-fixture.json'),
    JSON.stringify({ sessionId: auto.id, path: auto.path, projectId: one.project.id }),
  )
  // Browser tests the explicit UI cleanup action, using this clean task.
  const two = await fixture(['apps/web', 'services/api'])
  const multi = await two.launch({ mode: 'worktree' })

  await ok(route(multi.id) + '/project-organization', { settled: true }, 'PATCH')
  await writeFile(resolve(multi.path, 'outside.txt'), 'outside')
  assert.equal((await ok(w(multi.id) + '/retention-preview')).eligible, false)
  assert.equal(await readFile(resolve(multi.path, 'outside.txt'), 'utf8'), 'outside')
  await rm(resolve(multi.path, 'outside.txt'))
  const m = await ok(w(multi.id) + '/retention-preview')

  assert.equal(m.eligible, true)
  assert.equal(m.repositories.length, 2)
  await writeFile(
    resolve(root, 'retention-ui-fixture.json'),
    JSON.stringify({
      sessionId: multi.id,
      path: multi.path,
      projectId: two.project.id,
      repositories: m.repositories,
    }),
  )
  console.log(
    'Shared managed worktree refused; non-opted-in sweep preserved files; composite preview blocks extra files and identifies both clean repositories.',
  )
} finally {
  await closeDb()
}
