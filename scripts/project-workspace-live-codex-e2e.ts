// Requires a user-authorized real Codex connection. All Git/files are disposable.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const evidence = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(evidence, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(evidence, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const [platform, retryId, completedId] = process.argv.slice(2)

assert.ok(platform === 'mac' || platform === 'linux')
assert.equal(Boolean(retryId), Boolean(completedId))
const deviceId = 'project-e2e-codex-' + platform
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(300_000),
  })

  return {
    status: r.status,
    data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text(),
  }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data).slice(0, 1000))

  return r.data
}
const account = await ok('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const runtimeId = `local_${user.id}_${deviceId}_codex`
const mac = platform === 'mac'
const fixture = mac
  ? resolve(evidence, 'real-codex-mac')
  : (await readFile(resolve(evidence, 'real-codex-linux-path'), 'utf8')).trim()

if (!mac) assert.match(fixture, /^\/home\/manik\/\.ngertiin-real-codex-e2e\.[A-Za-z0-9]+$/)
const previous = completedId ? await ok('/agent/conversations/' + completedId) : undefined

if (previous) assert.equal(previous.runtimeId, runtimeId)
const existing = previous
  ? (await ok('/agent/projects')).find((p: any) => p.id === previous.workspace.projectId)
  : undefined
const root = existing?.rootPath ?? fixture + '/host-home/repos/codex-' + randomUUID()

assert.ok(root.startsWith(fixture + '/host-home/repos/'))
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
const ssh = (...args: string[]) =>
  execFileSync(
    'ssh',
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'manik', args.map(quote).join(' ')],
    { encoding: 'utf8' },
  ).trimEnd()
const git = (cwd: string, ...args: string[]) =>
  mac
    ? execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
    : ssh('git', '-C', cwd, ...args)
const read = async (cwd: string, relative: string) =>
  mac
    ? (await readFile(resolve(cwd, relative), 'utf8')).trimEnd()
    : ssh('cat', cwd + '/' + relative)

if (!previous && mac) {
  await mkdir(root, { recursive: true })
  await writeFile(resolve(root, 'base.txt'), 'source branch unchanged\n')
} else if (!previous) {
  ssh('mkdir', '-p', root)
  ssh('sh', '-c', 'printf "source branch unchanged\\n" > "$1/base.txt"', 'sh', root)
}
if (!previous) {
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Project E2E')
  git(root, 'config', 'user.email', 'project-e2e@example.test')
  git(root, 'add', 'base.txt')
  git(root, 'commit', '-qm', 'initial')
}
const sourceHead = git(root, 'rev-parse', 'HEAD')
const project =
  existing ??
  (await ok(
    '/agent/projects',
    { deviceId, rootPath: root, name: 'Live Codex ' + platform + ' ' + randomUUID().slice(0, 8) },
    'POST',
    201,
  ))
const model = 'gpt-6.1-sol'

if (!previous)
  await ok(
    '/agent/projects/' + project.id,
    {
      expectedRevision: project.revision,
      settings: {
        defaultRuntimeId: runtimeId,
        defaultModel: model,
        workspaceMode: 'worktree',
        branchPrefix: 'live-e2e/',
      },
    },
    'PATCH',
  )
const eventual = async (
  fn: () => Promise<any>,
  predicate: (value: any) => boolean,
  timeout = 90000,
) => {
  const end = Date.now() + timeout
  let state

  do {
    state = await fn()
    if (predicate(state)) return state
    await Bun.sleep(500)
  } while (Date.now() < end)
  throw new Error('Timed out: ' + JSON.stringify(state).slice(0, 1500))
}
const route = (id: string) => '/agent/conversations/' + id
const workspace = (id: string) => route(id) + '/project-workspace'
const settledRun = (id: string, streamId: string) =>
  eventual(
    async () => (await ok(workspace(id) + '/runs')).find((r: any) => r.streamId === streamId),
    (r) => r?.state === 'ready',
  )
const prompt = async (id: string, text: string, first = false) => {
  const streamId = randomUUID(),
    messageId = randomUUID()

  console.log('Submitting real Codex turn', id, streamId)
  const chat = await request('/agent/chat', {
    id,
    streamId,
    teamId,
    runtimeId,
    agentRuntime: 'codex',
    ...(first
      ? {
          workspace: {
            kind: 'folder',
            projectId: project.id,
            path: root,
            selection: { mode: 'worktree' },
          },
          initialSessionConfig: { model, effort: 'low', fast: 'off' },
        }
      : {}),
    messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
  })

  assert.equal(chat.status, 200, JSON.stringify(chat.data).slice(-1200))
  assert.ok(
    typeof chat.data === 'string' && chat.data.includes('LIVE_CODEX_DONE'),
    String(chat.data).slice(-2000),
  )
  const run = await settledRun(id, streamId)
  const task = await ok(route(id))
  const index = task.messages.findIndex((m: any) => m.id === messageId)

  assert.ok(index >= 0)
  const answer = task.messages
    .slice(index + 1)
    .filter((m: any) => m.role === 'assistant')
    .flatMap((m: any) => m.parts.filter((p: any) => p.type === 'text').map((p: any) => p.text))
    .join('')

  assert.ok(answer.includes('LIVE_CODEX_DONE'), answer)
  assert.equal(task.workspace.projectId, project.id)
  assert.equal(task.runtimeId, runtimeId)
  assert.ok(task.workspace.path.startsWith(fixture + '/host-home/.ngertiin/project-worktrees/'))
  assert.equal(task.messages.filter((m: any) => m.role === 'user' && m.id === messageId).length, 1)
  const cfg = await ok(route(id) + '/model-config')

  assert.equal(
    cfg.options.find((o: any) => o.kind === 'model')?.currentValue,
    model,
    JSON.stringify(cfg).slice(0, 800),
  )
  const diff = await ok(workspace(id) + '/diff?mode=run&runId=' + run.id)

  console.log(
    'Settled live Codex Run:',
    run.id,
    diff.files
      .map((f: any) => f.path)
      .sort()
      .join(', '),
  )

  return { id, task, run, diff, streamId, messageId }
}
const id = retryId ?? randomUUID(),
  otherId = completedId ?? randomUUID()
const wording = (name: string) =>
  `This is an authorized disposable Git-worktree E2E test. Work only in your current working directory. Do not read personal files, credentials or any parent directory; do not use network, Git push, MCP, or other agents. Perform actual local file writes: create ${name}.txt containing exactly "${name} first" plus newline, and nested/${name}.ts containing exactly "export const ${name} = true;" plus newline. Do not modify any other files or commit. Finish with the exact token LIVE_CODEX_DONE.`
let first, other

if (previous) {
  const retry = await ok(route(id))

  assert.equal(retry.workspace.projectId, project.id)
  assert.equal(retry.runtimeState.state, 'idle', 'Never replay a live or unknown Run')
  const run = (await ok(workspace(otherId) + '/runs')).find((r: any) => r.state === 'ready')

  assert.ok(run)
  other = {
    task: previous,
    run,
    diff: await ok(workspace(otherId) + '/diff?mode=run&runId=' + run.id),
  }
  first = await prompt(id, wording('alpha'))
} else {
  ;[first, other] = await Promise.all([
    prompt(id, wording('alpha'), true),
    prompt(otherId, wording('beta'), true),
  ])
}
const paths = (v: any) => v.diff.files.map((f: any) => f.path).sort()

assert.deepEqual(paths(first), ['alpha.txt', 'nested/alpha.ts'])
assert.deepEqual(paths(other), ['beta.txt', 'nested/beta.ts'])
assert.notEqual(first.task.workspace.path, other.task.workspace.path)
assert.equal(await read(first.task.workspace.path, 'alpha.txt'), 'alpha first')
assert.equal(await read(first.task.workspace.path, 'nested/alpha.ts'), 'export const alpha = true;')
assert.equal(await read(other.task.workspace.path, 'beta.txt'), 'beta first')
assert.equal(await read(other.task.workspace.path, 'nested/beta.ts'), 'export const beta = true;')
assert.equal(git(root, 'rev-parse', 'HEAD'), sourceHead)
assert.equal(git(root, 'status', '--porcelain'), '')
assert.equal(await read(root, 'base.txt'), 'source branch unchanged')
const second = await prompt(
  id,
  'E2E follow-up in the same checkout only: change alpha.txt to exactly "alpha second" plus newline. Leave every other file unchanged. Do not use network, MCP, other agents, or personal files. Finish with LIVE_CODEX_DONE.',
)

assert.equal(second.task.workspace.path, first.task.workspace.path)
assert.deepEqual(paths(second), ['alpha.txt'])
assert.equal(await read(second.task.workspace.path, 'alpha.txt'), 'alpha second')
const historical = await ok(
  workspace(id) +
    '/diff?' +
    new URLSearchParams({ mode: 'run', runId: first.run.id, path: 'alpha.txt' }),
)

assert.ok(historical.patch.includes('+alpha first'))
assert.equal(git(root, 'status', '--porcelain'), '')
await writeFile(
  resolve(evidence, 'live-codex-' + platform + '-fixture.json'),
  JSON.stringify({
    project,
    id,
    otherId,
    firstRun: first.run.id,
    secondRun: second.run.id,
    otherRun: other.run.id,
    model,
    paths: [first.task.workspace.path, other.task.workspace.path],
  }),
)
console.log(
  'Confirmed real GPT-6.1 Sol:',
  platform,
  previous
    ? 'retry after confirmed native cancellation, reused confirmed sibling, follow-up Run, unchanged root.'
    : 'two concurrent independent worktrees, three native turns, distinct Run diffs and unchanged root.',
)
