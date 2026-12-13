// Actual provider turn through the real gateway, with an isolated backend restart.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve('.dev/project-workspace-e2e')
const info = JSON.parse(await readFile(resolve(root, 'live-codex-mac-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const mode = process.argv[2]
const finalReceipt = process.argv[3] === 'receipt-final'
const offlineReceipt = process.argv[3] === 'receipt-offline' || finalReceipt
const receipt = process.argv[3] === 'receipt' || offlineReceipt
const natural = process.argv[3] === 'natural' || receipt
const stateFile = resolve(
  root,
  receipt
    ? offlineReceipt
      ? finalReceipt
        ? 'live-codex-recovery-final-fixture.json'
        : 'live-codex-recovery-offline-fixture.json'
      : 'live-codex-recovery-output-fixture.json'
    : natural
      ? 'live-codex-recovery-natural-fixture.json'
      : 'live-codex-recovery-fixture.json',
)

assert.ok(mode === 'start' || mode === 'finish')
const request = async (path: string, body?: unknown) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  assert.equal(r.status, 200, path)

  return r
}
const get = async (path: string) => (await request(path)).json()
const user = await get('/auth/me')

assert.equal((user.user ?? user).email, 'project-e2e@example.test')
const id = offlineReceipt
    ? process.argv[4]
    : receipt
      ? JSON.parse(await readFile(resolve(root, 'live-codex-delegation-fixture.json'), 'utf8'))
          .childId
      : natural
        ? info.otherId
        : info.id,
  route = '/agent/conversations/' + id,
  w = route + '/project-workspace'
const eventual = async (fn: () => Promise<any>, test: (v: any) => boolean, ms = 90000) => {
  const end = Date.now() + ms
  let result

  do {
    result = await fn()
    if (test(result)) return result
    await Bun.sleep(300)
  } while (Date.now() < end)
  throw new Error('Timed out: ' + JSON.stringify(result).slice(0, 1000))
}

if (mode === 'start') {
  const before = await get(route),
    cwd = before.workspace.path

  assert.ok(
    cwd.startsWith(resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/'),
  )
  assert.ok(
    ['idle', 'dormant'].includes(before.runtimeState.state) && before.runtimeState.actions.send,
  )
  const streamId = randomUUID(),
    messageId = randomUUID()
  const text =
    'Authorized disposable checkout recovery test. Use a single local shell command exactly as written: printf "started\\n" > recovery-start.txt; sleep ' +
    (natural ? '20' : '35') +
    '; printf "finished\\n" > recovery-end.txt . Do not inspect any parent directory, personal files, MCP, network, or Git remotes. Do not edit other files. After that command completes, reply RECOVERY_CODEX_DONE.'
  const stream = request('/agent/chat', {
    id,
    streamId,
    teamId,
    runtimeId: before.runtimeId,
    agentRuntime: 'codex',
    messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
  })
    .then((r) => r.text())
    .catch(() => null)
  const active = await eventual(
    async () => ({
      task: await get(route),
      start: await readFile(resolve(cwd, 'recovery-start.txt'), 'utf8').catch(() => null),
      end: await readFile(resolve(cwd, 'recovery-end.txt'), 'utf8').catch(() => null),
    }),
    (s) =>
      s.start === 'started\n' &&
      s.end === null &&
      s.task.runtimeState?.execution?.state === 'active',
    60000,
  )
  const execution = active.task.runtimeState.execution.id
  const run = (await get(w + '/runs')).find((r: any) => r.streamId === streamId)

  assert.ok(run && run.state === 'awaiting_end')
  await writeFile(
    stateFile,
    JSON.stringify({ id, cwd, streamId, messageId, execution, runId: run.id }, null, 2),
  )
  console.log(
    'Actual native execution active, first effect present, second absent; restart isolated backend now.',
  )
  await stream
} else {
  const f = JSON.parse(await readFile(stateFile, 'utf8'))

  assert.equal(f.id, id)
  // Do not claim a finish from a detached stream: native state and persisted Run decide.
  const state = await eventual(
    async () => ({
      task: await get(route),
      run: (await get(w + '/runs')).find((r: any) => r.id === f.runId),
    }),
    (s) =>
      s.task.runtimeState?.state === 'idle' &&
      s.run?.state === 'ready' &&
      (!natural ||
        s.task.messages
          .slice(s.task.messages.findIndex((m: any) => m.id === f.messageId) + 1)
          .some(
            (m: any) =>
              m.role === 'assistant' &&
              m.parts.some((p: any) => p.type === 'text' && p.text.includes('RECOVERY_CODEX_DONE')),
          )),
    180000,
  )
  const diff = await get(w + '/diff?mode=run&runId=' + f.runId)

  assert.deepEqual(diff.files.map((x: any) => x.path).sort(), [
    'recovery-end.txt',
    'recovery-start.txt',
  ])
  assert.equal(await readFile(resolve(f.cwd, 'recovery-start.txt'), 'utf8'), 'started\n')
  assert.equal(await readFile(resolve(f.cwd, 'recovery-end.txt'), 'utf8'), 'finished\n')
  assert.equal(
    state.task.messages.filter((m: any) => m.role === 'user' && m.id === f.messageId).length,
    1,
  )
  assert.equal(state.task.workspace.path, f.cwd)
  assert.equal(state.task.runtimeState.execution.id, f.execution)
  assert.equal(state.task.runtimeState.execution.state, 'finished')
  if (natural) {
    assert.equal(state.task.runtimeState.phase, 'idle')
    const index = state.task.messages.findIndex((m: any) => m.id === f.messageId)

    assert.ok(
      state.task.messages
        .slice(index + 1)
        .some(
          (m: any) =>
            m.role === 'assistant' &&
            m.parts.some((p: any) => p.type === 'text' && p.text.includes('RECOVERY_CODEX_DONE')),
        ),
    )
  }
  if (offlineReceipt) {
    const recovered = state.task.messages.filter((message: any) => message.id === f.streamId)

    assert.equal(recovered.length, 1)
    assert.equal(recovered[0].role, 'assistant')
    assert.equal(state.task.messages.at(-1)?.id, f.streamId)
  }
  console.log(
    'Real Codex Run recovered after backend restart with original checkpoint, both actual files, stable native Task and one user message. Native terminal phase:',
    state.task.runtimeState.phase,
  )
}
