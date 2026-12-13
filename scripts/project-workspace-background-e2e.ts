// Real Git, isolated API/Mongo and Computer tunnel. Local upload-pack throttling
// is fixture-only and restored by the cleanup stage. No external provider calls.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile, chmod, unlink, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import { prepareBackgroundFixture } from './project-workspace-background-fixture'

const {
  root,
  fixturePath,
  fixtureConfig,
  backupPath,
  request,
  ok,
  deviceId,
  createRepo,
  createTaskProject,
  bodyFor,
  taskRoute,
  prep,
  eventual,
} = await prepareBackgroundFixture()

const mode = process.argv.at(-1)

if (mode === 'start') {
  const source = await createRepo('background-clone-source', randomBytes(3 * 1024 * 1024))
  const hook = resolve(root, 'background-pack-hook.sh')

  // Actual pack-objects output is slowed down, not replaced. Only fixture HOME uses this hook.
  await writeFile(
    hook,
    `#!/bin/sh\n"$@" | python3 -c 'import sys,time\nwhile True:\n b=sys.stdin.buffer.read(65536)\n if not b: break\n sys.stdout.buffer.write(b); sys.stdout.buffer.flush(); time.sleep(0.85)'\n`,
  )
  await chmod(hook, 0o700)
  const config = await readFile(fixtureConfig, 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return null
    throw e
  })

  await writeFile(backupPath, JSON.stringify({ config }))
  execFileSync('git', ['config', '--file', fixtureConfig, 'uploadpack.packObjectsHook', hook])
  const clone = {
    operationId: randomUUID(),
    deviceId,
    rootPath: resolve(root, 'folders', 'background-clone-' + randomUUID()),
    mode: 'clone',
    source,
  }
  const started = Date.now(),
    r = await request('/agent/projects/provision', clone)

  assert.equal(r.status, 202, JSON.stringify(r.data))
  assert.equal(r.data.operation.status, 'unknown')
  assert.ok(['starting', 'running'].includes(r.data.operation.hostState))
  const project = await createTaskProject(
    'Long setup E2E ' + randomUUID().slice(0, 8),
    "printf 'start\\n' >> setup-started.txt; sleep 38; printf 'done\\n' >> setup-done.txt",
  )
  const body = bodyFor(project),
    first = await request('/agent/chat', body)

  assert.equal(first.status, 202, JSON.stringify(first.data))
  assert.equal(first.data.status, 'preparing')
  const preparing = await eventual(
    () => ok(prep(body)),
    (row) => row.setupOperation?.hostState === 'running',
    15000,
  )

  assert.equal(preparing.state, 'preparing')
  assert.equal(preparing.setupOperation.hostState, 'running')
  assert.equal(await readFile(resolve(preparing.path, 'setup-started.txt'), 'utf8'), 'start\n')
  const detail = await ok(taskRoute(body))

  assert.equal(detail.messages.filter((m: any) => m.role === 'user').length, 1)
  assert.ok(!detail.activeRun)
  const checkouts = await ok('/agent/projects/' + project.id + '/checkouts')

  assert.equal(
    checkouts.worktrees.find((row: any) => row.path === preparing.path)?.unavailable,
    true,
  )
  assert.equal(
    (await request(taskRoute(body) + '/project-organization', { projectId: null }, 'PATCH')).status,
    409,
  )
  const shared = bodyFor(project)

  shared.workspace.selection = { mode: 'existing', path: preparing.path } as any
  const refused = await request('/agent/chat', shared)

  assert.equal(refused.status, 409)
  assert.equal(refused.data.error.code, 'project_workspace_not_ready')
  const alias = await ok(
    '/agent/projects',
    { deviceId, rootPath: preparing.path, name: 'Setup overlap E2E ' + randomUUID().slice(0, 8) },
    'POST',
    201,
  )
  const other = bodyFor(alias)

  other.workspace.selection = { mode: 'root' }
  const otherStart = await request('/agent/chat', {
    ...other,
    clientCapabilities: { serverQueue: true },
  })

  assert.ok([200, 202].includes(otherStart.status), JSON.stringify(otherStart.data))
  const overlap = await request(taskRoute(other) + '/project-workspace/file', {
    operationId: randomUUID(),
    path: 'overlap.txt',
    expectedRevision: null,
    text: 'must not write',
  })

  assert.equal(overlap.status, 409)
  assert.equal(overlap.data.error.code, 'project_checkout_busy')
  assert.equal(
    await stat(resolve(preparing.path, 'overlap.txt')).then(
      () => true,
      () => false,
    ),
    false,
  )
  for (const message of (await ok(taskRoute(other) + '/queue')).messages)
    if (message.mine) await ok(taskRoute(other) + '/queue/' + message.id, undefined, 'DELETE')
  await writeFile(
    fixturePath,
    JSON.stringify({
      source,
      clone,
      body,
      project,
      workspace: preparing.path,
      started,
      setupStarted: Date.now(),
      sourceHash: createHash('sha256')
        .update(await readFile(resolve(source, 'source.bin')))
        .digest('hex'),
    }),
  )
  console.log(
    'Actual throttled clone and 38-second setup launched; API returned 202, live host progress and durable single prompt established. Shared/overlapping checkout and Task mutation refused. Ready for backend restart.',
  )
} else if (mode === 'finish') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))
  const cloneResult = await eventual(
    () => request('/agent/projects/provision', f.clone),
    (r) => {
      if (r.status === 202) {
        assert.ok(['starting', 'running'].includes(r.data.operation.hostState))

        return false
      }
      assert.equal(r.status, 201, JSON.stringify(r.data))

      return true
    },
  )

  assert.ok(Date.now() - f.started >= 30_000, 'clone must exceed original local exec timeout')
  assert.equal(
    createHash('sha256')
      .update(await readFile(resolve(f.clone.rootPath, 'source.bin')))
      .digest('hex'),
    f.sourceHash,
  )
  assert.equal(
    (await ok('/agent/projects/provision', f.clone, 'POST', 201)).id,
    cloneResult.data.id,
  )
  const setupResult = await eventual(
    () => request('/agent/chat', f.body),
    (r) => {
      if (r.status === 202) {
        assert.equal(r.data.status, 'preparing')

        return false
      }
      assert.equal(r.status, 200, JSON.stringify(r.data))

      return true
    },
  )

  assert.equal(setupResult.status, 200)
  const detail = await ok(taskRoute(f.body))

  assert.equal(detail.workspace.state, 'ready')
  assert.equal(detail.workspace.path, f.workspace)
  assert.equal(await readFile(resolve(f.workspace, 'setup-started.txt'), 'utf8'), 'start\n')
  assert.equal(await readFile(resolve(f.workspace, 'setup-done.txt'), 'utf8'), 'done\n')
  assert.equal(
    detail.messages.filter((m: any) => m.role === 'user' && m.id === f.body.messages[0].id).length,
    1,
  )
  assert.ok(Date.now() - f.setupStarted >= 30_000, 'setup must survive local exec cutoff')
  console.log(
    'After backend restart, exact clone and setup IDs reconciled; actual Git content and single setup effect, original Task/prompt preserved.',
  )
  const p = await createTaskProject(
    'Cancel setup E2E ' + randomUUID().slice(0, 8),
    "printf 'attempt\\n' >> setup-attempts.txt; if [ ! -f setup-marker.txt ]; then touch setup-marker.txt; sleep 40; fi; printf 'done\\n' >> setup-done.txt",
  )
  const body = bodyFor(p),
    first = await request('/agent/chat', body)

  assert.equal(first.status, 202, JSON.stringify(first.data))
  const preparing = await eventual(
    () => ok(prep(body)),
    (row) => row.setupOperation?.hostState === 'running',
    15000,
  )

  assert.equal(preparing.setupOperation.hostState, 'running')
  assert.equal(
    (await request(taskRoute(body) + '/project-workspace/cancel-preparation', {}, 'POST')).status,
    200,
  )
  const stopped = await eventual(
    () => ok(prep(body)),
    (s) => s.state === 'cancelled' && s.setupOperation?.cancelled === true,
    20000,
  )

  assert.equal(stopped.setupOperation.status, 'failed')
  assert.equal(
    await stat(resolve(stopped.path, 'setup-done.txt')).then(
      () => true,
      () => false,
    ),
    false,
  )
  assert.equal((await request('/agent/chat', body)).status, 409)
  assert.equal(
    (await ok(taskRoute(body) + '/project-workspace/retry-preparation', {}, 'POST')).retried,
    1,
  )
  const retry = { ...body, streamId: randomUUID() }

  await eventual(
    () => request('/agent/chat', retry),
    (r) => {
      if (r.status === 202) return false
      assert.equal(r.status, 200, JSON.stringify(r.data))

      return true
    },
  )
  assert.equal(
    await readFile(resolve(stopped.path, 'setup-attempts.txt'), 'utf8'),
    'attempt\nattempt\n',
  )
  assert.equal(await readFile(resolve(stopped.path, 'setup-done.txt'), 'utf8'), 'done\n')
  assert.equal((await ok(taskRoute(body))).messages.filter((m: any) => m.role === 'user').length, 1)
  // A second slow project is used by the browser's genuine transport test.
  const uiProject = await createTaskProject(
    'Browser long setup ' + randomUUID().slice(0, 8),
    "printf 'start\\n' >> setup-started.txt; sleep 34; printf 'done\\n' >> setup-done.txt",
  )

  await writeFile(fixturePath, JSON.stringify({ ...f, uiProject }))
  console.log(
    'Actual host cancellation between preparation polls confirmed; no late effect, explicit retry ran only failed step and retained message.',
  )
} else if (mode === 'cleanup') {
  const { config } = JSON.parse(await readFile(backupPath, 'utf8'))

  if (config === null) await unlink(fixtureConfig)
  else await writeFile(fixtureConfig, config)
  console.log('Fixture-only Git hook configuration restored.')
} else throw new Error('Use start, finish or cleanup')
