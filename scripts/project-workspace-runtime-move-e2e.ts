// Real API, Mongo, Git and two exec tunnel identities. The dedicated move host
// advertises a test-only runtime catalog; it has no native transport or billing.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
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

  if (!response.headers.get('content-type')?.includes('json')) {
    await response.body?.cancel()

    return { status: response.status, data: null }
  }

  return { status: response.status, data: await response.json() }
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
  firstComputer = { ownerId: user.id, deviceId: 'project-e2e-move-one' },
  secondComputer = { ownerId: user.id, deviceId: 'project-e2e-move-two' }
const firstCodex = `local_${user.id}_${firstComputer.deviceId}_codex`,
  firstClaude = `local_${user.id}_${firstComputer.deviceId}`,
  secondCodex = `local_${user.id}_${secondComputer.deviceId}_codex`
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
const fixture = async (computer: typeof firstComputer, folders: string[]) => {
  const path = resolve(root, 'folders', 'move-' + randomUUID())

  for (const folder of folders) {
    const dir = resolve(path, folder)

    await mkdir(dir, { recursive: true })
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.name', 'Project E2E')
    git(dir, 'config', 'user.email', 'project-e2e@example.test')
    await writeFile(resolve(dir, 'file.txt'), 'root ' + folder + '\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'root')
  }
  let project = await ok(
    '/agent/projects',
    { deviceId: computer.deviceId, rootPath: path, name: 'Move E2E ' + randomUUID().slice(0, 8) },
    'POST',
    201,
  )

  if (folders[0])
    project = await ok(
      '/agent/projects/' + project.id,
      { expectedRevision: project.revision, settings: { repositoryFolders: folders } },
      'PATCH',
    )

  return project
}
const one = await fixture(firstComputer, [''])
const two = await fixture(secondComputer, ['apps/web', 'services/api'])
const sessionId = randomUUID()
const route = '/agent/conversations/' + sessionId,
  w = route + '/project-workspace'
const messageId = randomUUID()

await ok('/agent/chat', {
  id: sessionId,
  streamId: randomUUID(),
  teamId,
  runtimeId: firstCodex,
  workspace: {
    kind: 'folder',
    projectId: one.id,
    path: one.rootPath,
    selection: { mode: 'worktree' },
  },
  messages: [
    { id: messageId, role: 'user', parts: [{ type: 'text', text: 'Move E2E fixture only.' }] },
  ],
})
const original = await ok(route)

assert.equal(original.workspace.state, 'ready')
const oldPath = original.workspace.path

assert.ok(oldPath.startsWith(resolve(root, 'move-host-home/.ngertiin/project-worktrees') + '/'))
// The fixture transport cannot execute model calls. Wait for any failed initial
// run to settle and withdraw only any fixture human queue item.
async function idle() {
  const deadline = Date.now() + 60_000

  do {
    const detail = await ok(route)
    const queue = await ok(route + '/queue')

    for (const message of queue.messages)
      if (message.mine) await ok(route + '/queue/' + message.id, undefined, 'DELETE')
    if (!detail.activeRun && !queue.messages.some((m: { mine: boolean }) => !m.mine)) return detail
    await Bun.sleep(500)
  } while (Date.now() < deadline)
  throw new Error('Fixture did not become idle')
}
await idle()
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { beginCheckoutRun } = await import('../apps/server/src/lib/agent/projects/project-runs')
const { drainAgentProducers } = await import('../apps/server/src/lib/agent/producer-drain')
const { snapshotCommand, parseSnapshot } =
  await import('../apps/server/src/lib/agent/projects/snapshots')

await connectDb()
try {
  const taskFilter = { sessionId, userId: user.id, teamId }
  const checkout = {
    sessionId,
    projectId: one.id,
    workspaceId: original.workspace.workspaceId,
    runtimeId: firstCodex,
    path: oldPath,
    repositoryRoot: oldPath,
    computer: firstComputer,
  }
  const capture = async (_scope: unknown, _computer: unknown, path: string, ref: string) =>
    parseSnapshot(execFileSync('sh', ['-c', snapshotCommand(path, ref)], { encoding: 'utf8' }))
  const run = await beginCheckoutRun(scope, checkout, randomUUID(), undefined, capture)

  await run.beforePrompt()
  await writeFile(resolve(oldPath, 'file.txt'), 'old computer edit\n')
  await run.finished({})
  assert.equal(await drainAgentProducers(10000), true)
  const rows = await ok(w + '/runs')
  const snapshot = rows.find((row: { state: string }) => row.state === 'ready')

  assert.ok(snapshot)
  // Explicit fixture transcript marker, not model output: keep the baseline
  // move's failed-prompt automatic retry out of this workspace-binding test.
  const { appendTranscriptMessages } = await import('../apps/server/src/lib/agent/db')

  await appendTranscriptMessages({
    sessionId,
    userId: user.id,
    teamId,
    title: original.title,
    firstMessage: 'Move E2E fixture only.',
    source: 'app',
    preserveTitle: true,
    runtimeId: firstCodex,
    agentRuntime: 'codex',
    messages: [
      {
        id: randomUUID(),
        role: 'assistant',
        parts: [{ type: 'text', text: 'Fixture transcript marker (no provider turn).' }],
      },
    ],
  })
  const same = await ok(route + '/runtime', { runtimeId: firstClaude })

  assert.equal(same.workspace.workspaceId, original.workspace.workspaceId)
  assert.equal(same.workspace.runtimeId, firstClaude)
  assert.equal(same.workspace.path, oldPath)
  const current = await idle()

  assert.equal(current.workspace.runtimeId, firstClaude)
  const beforeMove = await db().collection('agent_conversations').findOne(taskFilter)

  assert.equal(beforeMove!.workspaceHistory?.length ?? 0, 0)
  // Exact selection from target Computer's scoped registered Projects.
  const preview = await ok(route + '/runtime-move?runtimeId=' + encodeURIComponent(secondCodex))

  assert.ok(preview.projectDestination.projects.some((p: { id: string }) => p.id === two.id))
  assert.ok(!preview.projectDestination.projects.some((p: { id: string }) => p.id === one.id))
  const missing = await request(route + '/runtime', { runtimeId: secondCodex })

  assert.equal(missing.status, 409)
  assert.equal(missing.data.error.code, 'project_move_destination_required')
  const wrong = await request(route + '/runtime', {
    runtimeId: secondCodex,
    projectMove: { operationId: randomUUID(), projectId: one.id, selection: { mode: 'root' } },
  })

  assert.equal(wrong.status, 409)
  assert.equal(wrong.data.error.code, 'project_move_destination_invalid')
  const blockedTerminal = randomUUID()

  await db()
    .collection('agent_project_terminals')
    .insertOne({
      _id: blockedTerminal,
      ...scope,
      checkout: { ...checkout, runtimeId: firstClaude },
      state: 'open',
    } as never)
  try {
    const withTerminal = await request(route + '/runtime', {
      runtimeId: secondCodex,
      projectMove: { operationId: randomUUID(), projectId: two.id, selection: { mode: 'root' } },
    })

    assert.equal(withTerminal.status, 409)
    assert.equal(withTerminal.data.error.code, 'project_terminal_active')
    assert.equal((await ok(route)).workspace.path, oldPath)
  } finally {
    await db()
      .collection('agent_project_terminals')
      .deleteOne({ _id: blockedTerminal } as never)
  }
  const input = {
    operationId: randomUUID(),
    projectId: two.id,
    selection: {
      mode: 'worktree',
      baseRefs: { 'apps/web': 'refs/heads/fixture-move', 'services/api': 'HEAD' },
    },
  }
  const move = { runtimeId: secondCodex, projectMove: input }
  const failed = await request(route + '/runtime', move)

  assert.equal(failed.status, 409, JSON.stringify(failed.data))
  assert.equal((await ok(route)).workspace.path, oldPath)
  assert.equal(await readFile(resolve(oldPath, 'file.txt'), 'utf8'), 'old computer edit\n')
  const pending = await ok(route + '/runtime-move?runtimeId=' + encodeURIComponent(secondCodex))

  assert.deepEqual(pending.projectDestination.pending, input)
  assert.equal(
    (
      await request(route + '/runtime', {
        runtimeId: secondCodex,
        projectMove: { ...input, selection: { mode: 'root' } },
      })
    ).status,
    409,
  )
  // Known missing base becomes available; exact receipt can be resumed.
  git(resolve(two.rootPath, 'apps/web'), 'branch', 'fixture-move')
  const moved = await ok(route + '/runtime', move)

  assert.equal(moved.runtimeId, secondCodex)
  assert.equal(moved.workspace.projectId, two.id)
  assert.equal(moved.workspace.computer.deviceId, secondComputer.deviceId)
  assert.notEqual(moved.workspace.path, oldPath)
  assert.equal(
    await readFile(resolve(moved.workspace.path, 'apps/web/file.txt'), 'utf8'),
    'root apps/web\n',
  )
  assert.equal(await readFile(resolve(oldPath, 'file.txt'), 'utf8'), 'old computer edit\n')
  const receipt = await ok(route + '/runtime', move)

  assert.equal(receipt.workspace.path, moved.workspace.path)
  const stored = await db().collection('agent_conversations').findOne(taskFilter)

  assert.equal(stored!.workspaceHistory.length, 1)
  assert.equal(stored!.workspaceHistory[0].workspace.path, oldPath)
  assert.equal(stored!.workspaceHistory[0].workspace.runtimeId, firstClaude)
  assert.equal(stored!.workspaceHistory[0].workspace.projectId, one.id)
  const after = await ok(route)

  assert.ok(after.messages.some((m: { id: string }) => m.id === messageId))
  assert.ok(
    (await ok(w + '/diff?mode=run&runId=' + snapshot.id + '&path=file.txt')).patch.includes(
      '+old computer edit',
    ),
  )
  assert.equal(
    (await request(w + '/restore-preview', { source: 'run', runId: snapshot.id, stage: 'start' }))
      .status,
    409,
  )
  assert.equal(await stat(resolve(moved.workspace.path, 'file.txt')).catch(() => null), null)
  await writeFile(
    resolve(root, 'runtime-move-ui-fixture.json'),
    JSON.stringify({
      sessionId,
      firstProject: one.id,
      secondProject: two.id,
      firstCodex,
      secondCodex,
      oldPath,
      currentPath: moved.workspace.path,
      runId: snapshot.id,
      firstProjectName: one.name,
    }),
  )
  console.log(
    'Actual API and Git: same-Computer provider change preserves checkout, cross-Computer requires explicit scoped destination, failure leaves original binding/history/dirty files, exact receipt resume commits new composite checkout, historical diff remains readable and restore to wrong checkout is refused.',
  )
} finally {
  await closeDb()
}
