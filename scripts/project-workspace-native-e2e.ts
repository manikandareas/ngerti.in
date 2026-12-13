// Actual API, MongoDB, Git, Computer tunnel and ACP-client execution against
// the explicitly synthetic native protocol fixture. No provider model/billing.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  deviceId = 'project-e2e-native'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return {
    status: r.status,
    data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text(),
  }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, `${path}: ${JSON.stringify(r.data).slice(0, 1500)}`)

  return r.data
}
const userResult = await ok('/auth/me'),
  user = userResult.user ?? userResult

assert.equal(user.email, 'project-e2e@example.test')
const runtimeId = `local_${user.id}_${deviceId}`
const eventual = async <T>(fn: () => Promise<T>, done: (t: T) => boolean, timeout = 120000) => {
  const end = Date.now() + timeout
  let last: T

  do {
    last = await fn()
    if (done(last)) return last
    await Bun.sleep(500)
  } while (Date.now() < end)
  throw new Error('Fixture timed out: ' + JSON.stringify(last!).slice(0, 2000))
}
const control = async (cwd: string, action: string, marker?: string) => {
  assert.ok(cwd.startsWith(root + '/'))
  const file = resolve(root, 'native-fixture-control', 'command-' + randomUUID() + '.json')

  await writeFile(file + '.tmp', JSON.stringify({ cwd, action, marker }))
  await rename(file + '.tmp', file)
  const result = await eventual(
    () =>
      readFile(file + '.done', 'utf8')
        .then((v) => JSON.parse(v))
        .catch(() => null),
    (v) => Boolean(v),
    10000,
  )

  assert.equal(result.ok, true, result.error)

  return result
}
const route = (sid: string) => '/agent/conversations/' + sid
const runs = (sid: string) => ok(route(sid) + '/project-workspace/runs')
const fixturePath = resolve(root, 'native-run-ui-fixture.json')
const mode = process.argv.at(-1)

if (mode === 'start') {
  const folder = resolve(root, 'folders', 'native-run-' + randomUUID())

  await mkdir(folder, { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trimEnd()

  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Project E2E')
  git('config', 'user.email', 'project-e2e@example.test')
  await writeFile(resolve(folder, 'base.txt'), 'initial\n')
  git('add', '-A')
  git('commit', '-qm', 'initial')
  const project = await ok(
    '/agent/projects',
    { deviceId, rootPath: folder, name: 'Native checkpoint E2E ' + randomUUID().slice(0, 8) },
    'POST',
    201,
  )
  const body = (text: string) => ({
    id: randomUUID(),
    streamId: randomUUID(),
    teamId,
    runtimeId,
    agentRuntime: 'claude-code',
    workspace: {
      kind: 'folder',
      projectId: project.id,
      path: folder,
      selection: { mode: 'worktree' },
    },
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
  })
  const first = body('Native protocol fixture initial prompt')
  const result = await request('/agent/chat', first)

  assert.equal(result.status, 200, JSON.stringify(result.data).slice(0, 1500))
  assert.ok(
    String(result.data).includes('Fixture interactive result.'),
    String(result.data).slice(0, 1200),
  )
  const task = await ok(route(first.id)),
    cwd = task.workspace.path

  assert.ok(cwd.startsWith(resolve(root, 'native-host-home/.ngertiin/project-worktrees') + '/'))
  const interactive = await eventual(
    () => runs(first.id),
    (r) => r.some((p: any) => p.state === 'ready' && p.streamId === first.streamId),
  )
  const initial = interactive.find((p: any) => p.streamId === first.streamId)

  assert.equal(initial.baselineKind, 'before_prompt')
  assert.equal(initial.origin, 'interactive')
  assert.equal(
    await readFile(resolve(cwd, 'interactive.txt'), 'utf8'),
    'fixture interactive edit\n',
  )
  console.log(
    'Actual chat ACP prompt accepted, actual working directory bound, before-prompt and end checkpoints ready.',
  )
  await control(cwd, 'start')
  const observed = await eventual(
    () => runs(first.id),
    (r) => r.some((p: any) => p.origin === 'runtime' && p.state === 'awaiting_end'),
  )
  const run = observed.find((p: any) => p.origin === 'runtime' && p.state === 'awaiting_end')

  await control(cwd, 'edit', 'runtime observed edit')
  await control(cwd, 'finish')
  const finished = await eventual(
    () => runs(first.id),
    (r) => r.some((p: any) => p.id === run.id && p.state === 'ready'),
  )
  const runtime = finished.find((p: any) => p.id === run.id)

  assert.equal(runtime.baselineKind, 'observed')
  assert.equal(runtime.origin, 'runtime')
  const diff = await ok(
    route(first.id) + '/project-workspace/diff?mode=run&runId=' + run.id + '&path=runtime.txt',
  )

  assert.ok(diff.patch.includes('+runtime observed edit'))
  for (const stage of ['start', 'end']) {
    const refusal = await request(route(first.id) + '/project-workspace/restore-preview', {
      source: 'run',
      runId: run.id,
      stage,
    })

    assert.equal(refusal.status, 409)
    assert.equal(refusal.data.error.code, 'project_checkpoint_review_only')
  }
  const detail = await ok(route(first.id))

  assert.equal(detail.messages.filter((m: any) => m.role === 'user').length, 1)
  assert.ok(
    detail.messages.some((m: any) => m.role === 'assistant' && m.turnOrigin === 'autonomous'),
  )
  console.log(
    'Actual native-initiated observation captured real edits, retained autonomous transcript, and refused misleading rewind.',
  )
  await control(cwd, 'start')
  const pending = await eventual(
    () => runs(first.id),
    (r) =>
      r.some((p: any) => p.origin === 'runtime' && p.id !== run.id && p.state === 'awaiting_end'),
  )
  const recovery = pending.find(
    (p: any) => p.origin === 'runtime' && p.id !== run.id && p.state === 'awaiting_end',
  )

  await control(cwd, 'edit', 'runtime recovery edit')
  const second = body('hold fixture prompt')
  // This real SSE request stays open until the fixture runtime ends the prompt.
  const held = request('/agent/chat', second).catch(() => null)
  const preparing = await eventual(
    async () => {
      try {
        return await ok(route(second.id))
      } catch {
        return null
      }
    },
    (t) => t?.workspace?.state === 'ready',
  )
  const pendingInteractive = await eventual(
    () => runs(second.id),
    (r) => r.some((p: any) => p.streamId === second.streamId && p.state === 'awaiting_end'),
  )
  const iRun = pendingInteractive.find((p: any) => p.streamId === second.streamId)

  await eventual(
    () => control(preparing.workspace.path, 'state').catch(() => null),
    (r) => r?.state?.execution?.state === 'active',
  )
  await writeFile(
    fixturePath,
    JSON.stringify({
      firstId: first.id,
      cwd,
      observedId: run.id,
      recoveryId: recovery.id,
      secondId: second.id,
      secondCwd: preparing.workspace.path,
      interactiveId: iRun.id,
      firstMessage: first.messages[0].id,
      secondMessage: second.messages[0].id,
    }),
  )
  console.log(
    'Both runtime-owned and interactive executions remain active with durable baseline. Restart the backend, then run finish.',
  )
  // The fixture backend restart is performed by the orchestrator, not here.
  void held
  process.exit(0)
} else if (mode === 'finish' || mode === 'finish-mutation') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))

  await control(f.cwd, 'finish')
  await control(f.secondCwd, 'finish')
  if (mode === 'finish-mutation') {
    // No Runs GET before this mutation: admission itself must recover the
    // exact preceding checkpoint before permitting a new filesystem effect.
    const input = {
      operationId: randomUUID(),
      path: 'after-native.txt',
      expectedRevision: null,
      text: 'post recovery mutation\n',
    }

    await eventual(
      async () => {
        const result = await request(route(f.firstId) + '/project-workspace/file', input)

        assert.ok(result.status === 200 || result.status === 409, JSON.stringify(result.data))

        return result
      },
      (r) => r.status === 200,
      150000,
    )
    assert.equal(await readFile(resolve(f.cwd, input.path), 'utf8'), input.text)
  }
  const recovered = await eventual(
    () => runs(f.firstId),
    (r) => r.some((p: any) => p.id === f.recoveryId && p.state === 'ready'),
    150000,
  )
  const native = recovered.find((p: any) => p.id === f.recoveryId)

  assert.equal(native.endKind, 'recovered_observed')
  assert.equal(native.baselineKind, 'observed')
  const firstPatch = await ok(
    route(f.firstId) +
      '/project-workspace/diff?mode=run&runId=' +
      f.recoveryId +
      '&path=runtime.txt',
  )

  assert.ok(firstPatch.patch.includes('+runtime recovery edit'))
  if (mode === 'finish-mutation') {
    const endFile = Bun.spawnSync([
      'git',
      '-C',
      f.cwd,
      'cat-file',
      '-e',
      native.end.commit + ':after-native.txt',
    ])

    assert.notEqual(endFile.exitCode, 0, 'The recovered checkpoint must precede the later mutation')
    console.log(
      'Mutation admission recovered the prior native run before allowing a new checkout write.',
    )
  }
  const iRows = await eventual(
    () => runs(f.secondId),
    (r) => r.some((p: any) => p.id === f.interactiveId && p.state === 'ready'),
    150000,
  )
  const iRun = iRows.find((p: any) => p.id === f.interactiveId)

  assert.equal(iRun.baselineKind, 'before_prompt')
  assert.equal(iRun.endKind, 'recovered_observed')
  const iPatch = await ok(
    route(f.secondId) +
      '/project-workspace/diff?mode=run&runId=' +
      f.interactiveId +
      '&path=interactive-recovery.txt',
  )

  assert.ok(iPatch.patch.includes('+fixture interactive partial'))
  const refusal = await request(route(f.secondId) + '/project-workspace/restore-preview', {
    source: 'run',
    runId: f.interactiveId,
    stage: 'end',
  })

  assert.equal(refusal.status, 409)
  assert.equal(refusal.data.error.code, 'project_checkpoint_review_only')
  assert.equal(
    (await ok(route(f.secondId))).messages.filter(
      (m: any) => m.role === 'user' && m.id === f.secondMessage,
    ).length,
    1,
  )
  console.log(
    'Exact runtime execution identity survived lost backend observer; recovered end snapshots used original receipts after lease expiry, not a fabricated baseline.',
  )
} else throw new Error('Use start, finish or finish-mutation')
