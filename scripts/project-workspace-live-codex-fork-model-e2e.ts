// Actual fork starts with the source's selected model, not another project or provider default.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve('.dev/project-workspace-e2e')
const info = JSON.parse(await readFile(resolve(root, 'live-codex-mac-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const ok = async (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(180000),
  })
  const d = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()

  assert.equal(r.status, 200, JSON.stringify(d).slice(0, 1200))

  return d
}
const me = await ok('/auth/me')

assert.equal((me.user ?? me).email, 'project-e2e@example.test')
const source = await ok('/agent/conversations/' + info.otherId)
const sourceRoute = '/agent/conversations/' + source.sessionId,
  pRoute = '/agent/projects/' + source.workspace.projectId

assert.ok(
  source.workspace.path.startsWith(
    resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/',
  ),
)
const model = (d: any) => d.options.find((o: any) => o.kind === 'model')?.currentValue

assert.equal(model(await ok(sourceRoute + '/model-config')), 'gpt-6.1-sol')
const original = await ok(pRoute)

await ok(
  pRoute,
  {
    expectedRevision: original.revision,
    settings: { ...original.settings, defaultModel: 'gpt-6.1-terra' },
  },
  'PATCH',
)
try {
  const edited = process.argv[2] === 'edited'
  const beforeMessageId = edited
    ? source.messages.findLast((message: any) => message.role === 'user')?.id
    : undefined

  if (edited) assert.ok(beforeMessageId)
  const input = {
    forkSessionId: randomUUID(),
    kind: edited ? 'fork' : 'side-chat',
    selection: { mode: 'worktree' },
    ...(beforeMessageId ? { beforeMessageId } : {}),
  }
  const fork = await ok(sourceRoute + '/project-workspace/fork', input)
  const route = '/agent/conversations/' + fork.sessionId

  assert.equal(fork.sessionId, input.forkSessionId)
  assert.equal(model(await ok(route + '/model-config')), 'gpt-6.1-sol')
  assert.equal((await ok(sourceRoute + '/project-workspace/fork', input)).sessionId, fork.sessionId)
  assert.equal(model(await ok(route + '/model-config')), 'gpt-6.1-sol')
  const before = await ok(route)

  if (beforeMessageId) {
    assert.ok(!before.messages.some((message: any) => message.id === beforeMessageId))
    const cut = source.messages.findIndex((message: any) => message.id === beforeMessageId)

    assert.deepEqual(
      before.messages.map((message: any) => message.id),
      source.messages
        .slice(0, cut)
        .filter((message: any) => message.parts.some((part: any) => part.type === 'text'))
        .map((message: any) => message.id),
    )
  }
  const msg = {
    id: randomUUID(),
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'Authorized disposable side chat model test: write only fork-model.txt with FORK_MODEL_DONE plus newline. No network, MCP, other agents or personal files. Reply FORK_MODEL_DONE.',
      },
    ],
  }
  const streamId = randomUUID()

  console.log(
    'Actual fork selected source GPT-6.1 Sol over different Project default; starting live turn:',
    fork.sessionId,
    streamId,
  )
  await ok('/agent/chat', {
    id: fork.sessionId,
    streamId,
    teamId,
    runtimeId: source.runtimeId,
    agentRuntime: 'codex',
    messages: [...before.messages.map(({ id, role, parts }: any) => ({ id, role, parts })), msg],
  })
  let current, run

  for (let i = 0; i < 120; i++) {
    current = await ok(route)
    run = (await ok(route + '/project-workspace/runs')).find((r: any) => r.streamId === streamId)
    if (
      run?.state === 'ready' &&
      current.messages.some(
        (m: any) =>
          m.role === 'assistant' &&
          m.parts.some((p: any) => p.type === 'text' && p.text.includes('FORK_MODEL_DONE')),
      )
    )
      break
    await Bun.sleep(500)
  }
  assert.equal(run?.state, 'ready')
  assert.equal(model(await ok(route + '/model-config')), 'gpt-6.1-sol')
  assert.equal(
    await readFile(resolve(current.workspace.path, 'fork-model.txt'), 'utf8'),
    'FORK_MODEL_DONE\n',
  )
  assert.equal(
    await readFile(resolve(source.workspace.path, 'fork-model.txt'), 'utf8').catch(() => null),
    null,
  )
  assert.deepEqual(
    (await ok(route + '/project-workspace/diff?mode=run&runId=' + run.id)).files.map(
      (f: any) => f.path,
    ),
    ['fork-model.txt'],
  )
  assert.deepEqual(
    (await ok(sourceRoute)).messages.map((m: any) => m.id),
    source.messages.map((m: any) => m.id),
  )
  console.log(
    'Live fork confirmed source model inheritance, stable retry, independent files and history.',
  )
} finally {
  const latest = await ok(pRoute)

  await ok(pRoute, { expectedRevision: latest.revision, settings: original.settings }, 'PATCH')
}
