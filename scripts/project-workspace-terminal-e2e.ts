// Actual Rust OpenAB gateway PTY through the real authenticated Computer tunnel,
// backend Project terminal websocket and Git checkout; no model transport is available.
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e'),
  token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  request = async (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const res = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null

    if (!data) await res.body?.cancel()

    return { status: res.status, data }
  }
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data).slice(0, 800))

  return r.data
}
const eventual = async <T>(fn: () => Promise<T>, done: (v: T) => boolean, timeout = 15000) => {
  let x: T
  const deadline = Date.now() + timeout

  do {
    x = await fn()
    if (done(x)) return x
    await Bun.sleep(150)
  } while (Date.now() < deadline)
  throw new Error('Timed out: ' + JSON.stringify(x!).slice(-1200))
}
const account = await ok('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const computer = { ownerId: user.id, deviceId: 'project-e2e-terminal' },
  runtimeId = `local_${user.id}_${computer.deviceId}`
const fixturePath = resolve(root, 'project-terminal-ui-fixture.json')
const route = (sid: string) => '/agent/conversations/' + sid,
  workspace = (sid: string) => route(sid) + '/project-workspace'
const projectPath = resolve(root, 'folders', 'terminal-' + randomUUID())

await mkdir(projectPath, { recursive: true })
const git = (path: string, ...args: string[]) =>
  execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trimEnd()

git(projectPath, 'init', '-q', '-b', 'main')
git(projectPath, 'config', 'user.name', 'Project E2E')
git(projectPath, 'config', 'user.email', 'project-e2e@example.test')
await writeFile(resolve(projectPath, 'base.txt'), 'terminal root\n')
git(projectPath, 'add', '-A')
git(projectPath, 'commit', '-qm', 'fixture')
git(projectPath, 'branch', 'terminal-branch')
let project = await ok(
  '/agent/projects',
  {
    deviceId: computer.deviceId,
    rootPath: projectPath,
    name: 'Actual Terminal E2E ' + randomUUID().slice(0, 8),
  },
  'POST',
  201,
)
const actionId = 'terminal-action-fixture'

project = await ok(
  '/agent/projects/' + project.id,
  {
    expectedRevision: project.revision,
    settings: {
      actions: [
        {
          id: actionId,
          name: 'Terminal fixture action',
          command:
            "printf 'action terminal bytes\\n' > action-terminal.txt; printf 'ACTION_FIXTURE_DONE\\n'; exit 0",
        },
      ],
    },
  },
  'PATCH',
)
const sid = randomUUID(),
  messageId = randomUUID()

await ok('/agent/chat', {
  id: sid,
  streamId: randomUUID(),
  teamId,
  runtimeId,
  agentRuntime: 'claude-code',
  workspace: {
    kind: 'folder',
    projectId: project.id,
    path: projectPath,
    selection: { mode: 'worktree' },
  },
  messages: [
    {
      id: messageId,
      role: 'user',
      parts: [{ type: 'text', text: 'Terminal fixture, no model transport' }],
    },
  ],
})
const task = await eventual(
  async () => {
    const detail = await ok(route(sid))
    const q = await ok(route(sid) + '/queue')

    for (const m of q.messages)
      if (m.mine) await ok(route(sid) + '/queue/' + m.id, undefined, 'DELETE')

    return detail
  },
  (t) => t.workspace?.state === 'ready' && !t.activeRun,
  45000,
)
const cwd = task.workspace.path

assert.ok(cwd.startsWith(resolve(root, 'terminal-host-home/.ngertiin/project-worktrees') + '/'))
const binding = { path: cwd, workspaceId: task.workspace.workspaceId, computer }
const path = '/teams/' + teamId + '/project-terminal/' + sid
const params = (b = binding, extra: Record<string, string> = {}) =>
  new URLSearchParams({ cols: '80', rows: '24', expectedWorkspace: JSON.stringify(b), ...extra })
// A stale client cannot open a PTY on another workspace even if it reaches the same runtime.
const stale = await fetch(api + path + '?' + params({ ...binding, path: projectPath }), {
  headers: {
    Authorization: 'Bearer ' + token,
    Upgrade: 'websocket',
    Connection: 'Upgrade',
    'Sec-WebSocket-Version': '13',
    'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
  },
})

assert.equal(stale.status, 409, await stale.text())
const connect = async (extra: Record<string, string> = {}) => {
  const socket = new WebSocket(api.replace('http:', 'ws:') + path + '?' + params(binding, extra), {
    headers: { Authorization: 'Bearer ' + token },
  } as any)
  let output = '',
    ready = false,
    exit: number | undefined,
    ended = false,
    err: string | undefined

  socket.addEventListener('message', (event) => {
    const frame = JSON.parse(String(event.data))

    if (frame.type === 'ready') ready = true
    else if (frame.type === 'data') {
      output += Buffer.from(frame.data, 'base64').toString('utf8')
      socket.send(JSON.stringify({ type: 'ack', sequence: frame.sequence }))
    } else if (frame.type === 'exit') exit = frame.code ?? 0
    else if (frame.type === 'error') err = frame.message
  })
  socket.addEventListener('close', () => {
    ended = true
  })
  socket.addEventListener('error', () => {
    err = 'socket error'
    ended = true
  })
  await eventual(
    async () => ({ ready, ended, err }),
    (x) => x.ready || x.ended || !!x.err,
    30000,
  )
  assert.equal(ready, true, err ?? 'terminal closed before ready')

  return {
    socket,
    output: () => output,
    send: (data: string) => socket.send(JSON.stringify({ type: 'input', data })),
    resize: (cols: number, rows: number) =>
      socket.send(JSON.stringify({ type: 'resize', cols, rows })),
    exit: () => exit,
    ended: () => ended,
    err: () => err,
    close: () => socket.close(),
  }
}
const terminal = await connect()

try {
  terminal.send(
    "printf '\\nCWD_BEGIN\\n'; pwd -P; printf 'CWD_END\\n'; printf 'terminal edit\\n' > terminal.txt\n",
  )
  await eventual(
    async () => terminal.output(),
    (s) => s.includes('CWD_BEGIN\r\n' + cwd + '\r\nCWD_END'),
    15000,
  )
  assert.equal(await readFile(resolve(cwd, 'terminal.txt'), 'utf8'), 'terminal edit\n')
  assert.equal(await stat(resolve(projectPath, 'terminal.txt')).catch(() => null), null)
  terminal.resize(101, 37)
  terminal.send("printf '\\nSIZE_BEGIN\\n'; stty size; printf 'SIZE_END\\n'\n")
  await eventual(
    async () => terminal.output(),
    (s) => s.includes('SIZE_BEGIN\r\n37 101\r\nSIZE_END'),
  )
  const blocked = await request(workspace(sid) + '/git', {
    operationId: randomUUID(),
    action: 'switch',
    branch: 'terminal-branch',
    expectedWorkspace: binding,
  })

  assert.equal(blocked.status, 409, JSON.stringify(blocked.data))
  assert.equal(blocked.data.error.code, 'project_terminal_active')
  terminal.send('sleep 30\n')
  await Bun.sleep(450)
  terminal.send('\x03')
  terminal.send("printf '\\nINTERRUPTED_OK\\n'\n")
  await eventual(
    async () => terminal.output(),
    (s) => s.includes('\r\nINTERRUPTED_OK\r\n'),
    10000,
  )
  terminal.send('exit\n')
  await eventual(async () => terminal.ended(), Boolean, 15000)
} finally {
  terminal.close()
}
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')

await connectDb()
try {
  await eventual(
    () =>
      db()
        .collection('agent_project_terminals')
        .countDocuments({ teamId, ownerId: user.id, 'checkout.sessionId': sid }),
    (n) => n === 0,
    15000,
  )
} finally {
  await closeDb()
}
assert.equal((await ok(workspace(sid) + '/file?path=terminal.txt')).text, 'terminal edit\n')
const action = await connect({ actionId })

try {
  await eventual(
    async () => action.output(),
    (s) => s.includes('\r\nACTION_FIXTURE_DONE\r\n'),
    15000,
  )
  assert.equal(
    await readFile(resolve(cwd, 'action-terminal.txt'), 'utf8'),
    'action terminal bytes\n',
  )
  await eventual(
    async () => action.output(),
    (s) => s.includes('Action exit: 0'),
    15000,
  )
  action.send('exit\n')
  await eventual(async () => action.ended(), Boolean, 15000)
} finally {
  action.close()
}
assert.equal(await stat(resolve(projectPath, 'action-terminal.txt')).catch(() => null), null)
await writeFile(
  fixturePath,
  JSON.stringify({ sid, projectPath, cwd, projectId: project.id, actionId, binding }),
)
console.log(
  'Actual Rust gateway PTY through actual Project API: exact cwd, input, resize, interrupt, live file effect, stale binding refusal, branch switch guard, confirmed exit, trusted action in the correct checkout; no provider model.',
)
