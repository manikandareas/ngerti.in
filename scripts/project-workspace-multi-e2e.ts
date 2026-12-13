// Real Git, API, fixture Mongo and Computer tunnel. Run lifecycle capture is
// exercised at its seam, with real Git snapshots (not completed model turns).
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { prepareRepositoryLayouts } from './project-workspace-multi-fixture'

const {
  root,
  request,
  ok,
  scope,
  computer,
  runtimeId,
  projectRoot,
  A,
  B,
  git,
  project,
  projectRoute,
  saved,
  w,
  body,
  launch,
  firstBody,
  first,
  shared,
} = await prepareRepositoryLayouts()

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
const reduced = await ok(
  projectRoute,
  { expectedRevision: saved.revision, settings: { ...saved.settings, repositoryFolders: [A] } },
  'PATCH',
)

assert.equal((await ok(w(firstBody.id) + '/repositories')).repositories.length, 2)
const newRoot = await launch(body({ mode: 'root' }))

assert.notEqual(newRoot.workspaceId, shared.workspaceId)
await ok(
  projectRoute,
  {
    expectedRevision: reduced.revision,
    settings: { ...reduced.settings, repositoryFolders: [A, B] },
  },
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
