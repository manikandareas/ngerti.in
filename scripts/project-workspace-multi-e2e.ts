// Real Git, API, fixture Mongo and Computer tunnel. Run lifecycle capture is
// exercised at its seam, with real Git snapshots (not completed model turns).
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, symlink, chmod, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'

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
async function ok(path: string, body?: unknown, method?: string, expected = 200) {
  const res = await request(path, body, method)

  assert.equal(res.status, expected, path + ': ' + JSON.stringify(res.data))

  return res.data
}
const account = await ok('/auth/me')
const user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const scope = { ownerId: user.id, teamId },
  computer = { ownerId: user.id, deviceId: 'project-e2e-mac' }
const runtimeId = `local_${user.id}_project-e2e-mac_codex`
const projectRoot = resolve(root, 'folders', 'multi-' + randomUUID())
const A = 'apps/web',
  B = 'services/api'
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()

for (const [relativePath, branch] of [
  [A, 'frontend-base'],
  [B, 'backend-base'],
] as const) {
  const cwd = resolve(projectRoot, relativePath)

  await mkdir(cwd, { recursive: true })
  git(cwd, 'init', '-q', '-b', 'main')
  git(cwd, 'config', 'user.name', 'Project E2E')
  git(cwd, 'config', 'user.email', 'project-e2e@example.test')
  await writeFile(resolve(cwd, 'README.md'), relativePath + '\n')
  await writeFile(resolve(cwd, '.gitignore'), 'ignored.txt\n')
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', 'root')
  git(cwd, 'switch', '-c', branch)
  await writeFile(resolve(cwd, 'base.txt'), branch)
  git(cwd, 'add', 'base.txt')
  git(cwd, 'commit', '-qm', 'base')
  git(cwd, 'switch', 'main')
}
await mkdir(resolve(projectRoot, 'notes'))
await writeFile(resolve(projectRoot, 'notes/shared.txt'), 'outside Git repositories')
await symlink(resolve(projectRoot, A), resolve(projectRoot, 'alias'))
const project = await ok(
  '/agent/projects',
  { deviceId: computer.deviceId, rootPath: projectRoot, name: 'Multi E2E ' + Date.now() },
  'POST',
  201,
)
const projectRoute = '/agent/projects/' + project.id
const discovery = await ok(projectRoute + '/repositories')

assert.deepEqual(discovery.folders, [A, B])
assert.ok(!discovery.folders.includes('alias'))
const reject = await request(
  projectRoute,
  { expectedRevision: project.revision, settings: { repositoryFolders: [A, A + '/nested'] } },
  'PATCH',
)

assert.equal(reject.status, 400)
assert.equal(
  (
    await request(
      projectRoute,
      { expectedRevision: project.revision, settings: { repositoryFolders: ['alias'] } },
      'PATCH',
    )
  ).status,
  409,
)
let saved = await ok(
  projectRoute,
  {
    expectedRevision: project.revision,
    settings: {
      repositoryFolders: [B, A],
      workspaceMode: 'worktree',
      actions: [{ id: 'pwd', name: 'Print repository cwd', command: 'pwd -P' }],
    },
  },
  'PATCH',
)

assert.deepEqual(saved.settings.repositoryFolders, [A, B])
const options = await ok(projectRoute + '/checkouts')

assert.equal(options.canWorktree, true)
assert.deepEqual(
  options.repositories.map((row: { relativePath: string }) => row.relativePath),
  [A, B],
)
assert.ok(options.repositories[0].refs.includes('refs/heads/frontend-base'))
assert.ok(options.repositories[1].refs.includes('refs/heads/backend-base'))
const route = (id: string) => '/agent/conversations/' + id
const w = (id: string) => route(id) + '/project-workspace'
const body = (selection: unknown) => ({
  id: randomUUID(),
  streamId: randomUUID(),
  teamId,
  runtimeId,
  workspace: { kind: 'folder', path: project.rootPath, projectId: project.id, selection },
  messages: [
    {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'Multi-repository workspace fixture' }],
    },
  ],
})
const launch = async (input: ReturnType<typeof body>) => {
  await ok('/agent/chat', input)
  const detail = await ok(route(input.id))

  assert.equal(detail.workspace.state, 'ready')
  assert.equal(
    detail.messages.filter((message: { role: string }) => message.role === 'user').length,
    1,
  )

  return detail.workspace
}
const select = {
  mode: 'worktree',
  baseRefs: { [A]: 'refs/heads/frontend-base', [B]: 'refs/heads/backend-base' },
}
const firstBody = body(select),
  secondBody = body({ mode: 'worktree' }),
  rootBody = body({ mode: 'root' })
const [first, second, shared] = await Promise.all([
  launch(firstBody),
  launch(secondBody),
  launch(rootBody),
])

assert.notEqual(first.path, second.path)
assert.equal(shared.path, projectRoot)
const layout = await ok(w(firstBody.id) + '/repositories')

assert.deepEqual(
  layout.repositories.map((row: { relativePath: string }) => row.relativePath),
  [A, B],
)
assert.equal(layout.shared, false)
assert.equal((await ok(w(rootBody.id) + '/repositories')).shared, true)
assert.equal(
  git(resolve(first.path, A), 'rev-parse', 'HEAD'),
  git(resolve(projectRoot, A), 'rev-parse', 'refs/heads/frontend-base'),
)
assert.equal(
  git(resolve(first.path, B), 'rev-parse', 'HEAD'),
  git(resolve(projectRoot, B), 'rev-parse', 'refs/heads/backend-base'),
)
assert.equal(await readFile(resolve(first.path, A, 'base.txt'), 'utf8'), 'frontend-base')
assert.equal(await readFile(resolve(first.path, B, 'base.txt'), 'utf8'), 'backend-base')
await assert.rejects(readFile(resolve(first.path, 'notes/shared.txt')), { code: 'ENOENT' })
assert.equal((await launch(firstBody)).path, first.path)
const reuse = body({ mode: 'existing', path: second.path })

assert.equal((await launch(reuse)).workspaceId, second.workspaceId)
const invalid = body({ mode: 'worktree', baseRefs: { [A]: 'HEAD', [B]: 'refs/heads/absent' } })

assert.equal((await request('/agent/chat', invalid)).status, 409)
const invalidTask = await ok(route(invalid.id))

assert.equal(invalidTask.workspace.state, 'failed')
assert.equal(invalidTask.messages[0].id, invalid.messages[0]!.id)
assert.equal(
  git(resolve(projectRoot, A), 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree ')).length,
  3,
)
console.log(
  'Discovered and configured separate Git roots, real concurrent layout, independent refs, shared root, existing reuse and all-repo preflight passed',
)

const hook = resolve(projectRoot, B, '.git/hooks/post-checkout')

await writeFile(hook, '#!/bin/sh\nexit 1\n')
await chmod(hook, 0o755)
const compensated = body(select)
const fail = await request('/agent/chat', compensated)

assert.equal(fail.status, 409, JSON.stringify(fail.data))
assert.equal(fail.data.error.code, 'project_layout_compensated')
const prep = await ok(w(compensated.id) + '/preparation')

assert.equal(prep.state, 'failed')
assert.equal(await stat(prep.path).catch(() => null), null)
await rm(hook)
assert.equal((await ok(w(compensated.id) + '/retry-preparation', undefined, 'POST')).retried, 1)
const retry = await launch({ ...compensated, streamId: randomUUID() })

assert.equal(retry.path, prep.path)
assert.ok(git(resolve(retry.path, A), 'branch', '--show-current').endsWith('-r1'))
assert.equal((await ok(route(compensated.id))).messages[0].id, compensated.messages[0]!.id)
await writeFile(hook, '#!/bin/sh\nprintf precious > ignored.txt\nexit 1\n')
await chmod(hook, 0o755)
const partial = body(select)
const incomplete = await request('/agent/chat', partial)

assert.equal(incomplete.status, 409, JSON.stringify(incomplete.data))
assert.equal(incomplete.data.error.code, 'project_layout_partial')
const partialPrep = await ok(w(partial.id) + '/preparation')

assert.equal(await readFile(resolve(partialPrep.path, B, 'ignored.txt'), 'utf8'), 'precious')
assert.equal((await ok(w(partial.id) + '/retry-preparation', undefined, 'POST')).retried, 0)
await rm(hook)
console.log(
  'Clean partial layout compensated and explicitly retried; dirty/ignored partial checkout preserved and not replayed',
)

const repoQuery = (repo: string) => '?repository=' + encodeURIComponent(repo)

await writeFile(resolve(first.path, A, 'run-a.txt'), 'before-a\n')
await writeFile(resolve(first.path, B, 'run-b.txt'), 'before-b\n')
assert.equal((await ok(w(firstBody.id) + '/git')).available, false)
assert.equal(
  (
    await request(w(firstBody.id) + '/git', {
      action: 'stage',
      paths: ['run-a.txt'],
      operationId: randomUUID(),
    })
  ).status,
  409,
)
assert.equal((await request(w(firstBody.id) + '/git?repository=notes')).status, 409)
const gitA = await ok(w(firstBody.id) + '/git' + repoQuery(A))
const gitB = await ok(w(firstBody.id) + '/git' + repoQuery(B))

assert.ok(gitA.files.some((file: { path: string }) => file.path === 'run-a.txt'))
assert.ok(!gitA.files.some((file: { path: string }) => file.path === 'run-b.txt'))
assert.ok(gitB.files.some((file: { path: string }) => file.path === 'run-b.txt'))
await ok(w(firstBody.id) + '/git', {
  action: 'stage',
  repository: A,
  paths: ['run-a.txt'],
  operationId: randomUUID(),
})
assert.equal(git(resolve(first.path, A), 'status', '--porcelain'), 'A  run-a.txt')
assert.equal(git(resolve(first.path, B), 'status', '--porcelain'), '?? run-b.txt')
const cwd = await ok(w(firstBody.id) + '/action', {
  actionId: 'pwd',
  repository: B,
  operationId: randomUUID(),
})

assert.equal(cwd.output.trim(), resolve(first.path, B))
const files = await ok(w(firstBody.id) + '/files?path=' + encodeURIComponent('apps/web'))

assert.ok(files.entries.some((entry: { name: string }) => entry.name === 'run-a.txt'))
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { beginCheckoutRun } = await import('../apps/server/src/lib/agent/projects/project-runs')
const { drainAgentProducers } = await import('../apps/server/src/lib/agent/producer-drain')
const { snapshotCommand, parseSnapshot } =
  await import('../apps/server/src/lib/agent/projects/snapshots')

await connectDb()
let runId: string

try {
  const row = await db()
    .collection('agent_project_workspaces')
    .findOne({ _id: first.workspaceId, ...scope } as never)

  assert.ok(row?.repositories)
  const checkout = {
    sessionId: firstBody.id,
    runtimeId,
    projectId: project.id,
    workspaceId: first.workspaceId,
    path: first.path,
    repositoryRoot: null,
    computer,
    repositories: row.repositories,
  }
  const capture = async (_scope: unknown, _computer: unknown, path: string, reference: string) =>
    parseSnapshot(
      execFileSync('sh', ['-c', snapshotCommand(path, reference)], { encoding: 'utf8' }),
    )
  const streamId = randomUUID()
  const run = await beginCheckoutRun(scope, checkout, streamId, undefined, capture)

  await run.beforePrompt()
  assert.equal(
    (
      await request(w(firstBody.id) + '/git', {
        action: 'unstage',
        repository: A,
        paths: ['run-a.txt'],
        operationId: randomUUID(),
      })
    ).status,
    409,
  )
  await writeFile(resolve(first.path, A, 'run-a.txt'), 'after-a\n')
  await writeFile(resolve(first.path, B, 'run-b.txt'), 'after-b\n')
  await run.finished({})
  assert.equal(await drainAgentProducers(10000), true)
  const rows = await ok(w(firstBody.id) + '/runs')
  const record = rows.find((item: { streamId: string }) => item.streamId === streamId)

  assert.equal(record.state, 'ready')
  assert.equal(record.repositories.length, 2)
  runId = record.id
  const partialStream = randomUUID()
  const partialRun = await beginCheckoutRun(
    scope,
    checkout,
    partialStream,
    undefined,
    async (s, c, path, ref) => {
      if (path === resolve(first.path, B)) throw new Error('Intentional snapshot fixture failure')

      return capture(s, c, path, ref)
    },
  )

  await partialRun.finished({})
  assert.equal(await drainAgentProducers(10000), true)
  const partialRecord = (await ok(w(firstBody.id) + '/runs')).find(
    (item: { streamId: string }) => item.streamId === partialStream,
  )

  assert.equal(partialRecord.state, 'partial')
  assert.equal(
    partialRecord.repositories.find((item: { relativePath: string }) => item.relativePath === B)
      .state,
    'failed',
  )
  assert.equal(
    (
      await request(
        w(firstBody.id) +
          '/diff?mode=run&runId=' +
          partialRecord.id +
          '&repository=' +
          encodeURIComponent(B),
      )
    ).status,
    409,
  )
} finally {
  await closeDb()
}
for (const [repo, file] of [
  [A, 'run-a.txt'],
  [B, 'run-b.txt'],
] as const) {
  const diff = await ok(
    w(firstBody.id) + '/diff?mode=run&runId=' + runId + '&repository=' + encodeURIComponent(repo),
  )

  assert.ok(diff.files.some((row: { path: string }) => row.path === file))
  assert.equal(diff.files.length, 1)
}
const preview = await ok(w(firstBody.id) + '/restore-preview', {
  source: 'run',
  runId,
  stage: 'start',
  repository: A,
})

await ok(w(firstBody.id) + '/restore', { restoreId: preview.restoreId })
assert.equal(await readFile(resolve(first.path, A, 'run-a.txt'), 'utf8'), 'before-a\n')
assert.equal(await readFile(resolve(first.path, B, 'run-b.txt'), 'utf8'), 'after-b\n')
assert.equal(git(resolve(first.path, A), 'show', ':run-a.txt'), 'before-a')
assert.equal(
  (
    await request(w(firstBody.id) + '/restore-preview', {
      source: 'backup',
      restoreId: preview.restoreId,
      repository: B,
    })
  ).status,
  409,
)
const undo = await ok(w(firstBody.id) + '/restore-preview', {
  source: 'backup',
  restoreId: preview.restoreId,
  repository: A,
})

await ok(w(firstBody.id) + '/restore', { restoreId: undo.restoreId })
assert.equal(await readFile(resolve(first.path, A, 'run-a.txt'), 'utf8'), 'after-a\n')
assert.equal(await readFile(resolve(first.path, B, 'run-b.txt'), 'utf8'), 'after-b\n')
await ok(w(firstBody.id) + '/git', {
  action: 'unstage',
  repository: A,
  paths: ['run-a.txt'],
  operationId: randomUUID(),
})
const side = await ok(w(firstBody.id) + '/fork', {
  forkSessionId: randomUUID(),
  kind: 'side-chat',
  selection: { mode: 'worktree' },
})

assert.notEqual(side.workspace.path, first.path)
for (const repo of [A, B])
  assert.equal(
    git(resolve(side.workspace.path, repo), 'rev-parse', 'HEAD'),
    git(resolve(first.path, repo), 'rev-parse', 'HEAD'),
  )
saved = await ok(
  projectRoute,
  { expectedRevision: saved.revision, settings: { ...saved.settings, repositoryFolders: [A] } },
  'PATCH',
)
assert.equal((await ok(w(firstBody.id) + '/repositories')).repositories.length, 2)
const newRoot = await launch(body({ mode: 'root' }))

assert.notEqual(newRoot.workspaceId, shared.workspaceId)
saved = await ok(
  projectRoute,
  { expectedRevision: saved.revision, settings: { ...saved.settings, repositoryFolders: [A, B] } },
  'PATCH',
)
for (const rel of [A, B]) {
  assert.equal(git(resolve(projectRoot, rel), 'branch', '--show-current'), 'main')
  assert.equal(git(resolve(projectRoot, rel), 'status', '--porcelain'), '')
}
await writeFile(
  resolve(root, 'multi-ui-fixture.json'),
  JSON.stringify({
    projectId: project.id,
    projectName: project.name,
    sessionId: firstBody.id,
    path: first.path,
    runId,
    repositoryA: A,
    repositoryB: B,
  }),
)
console.log(
  'Repository-scoped Git, Actions, Files, captured run/partial state, per-repo restore and recovery, source HEAD side chat and immutable layout bindings passed; no real provider turns.',
)
