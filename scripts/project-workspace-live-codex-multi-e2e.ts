// Real model on remote Linux, two Git repositories under a single Project Task.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const evidence = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(evidence, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(evidence, 'team-id'), 'utf8')).trim()
const base = (await readFile(resolve(evidence, 'real-codex-linux-path'), 'utf8')).trim()

assert.match(base, /^\/home\/manik\/\.ngertiin-real-codex-e2e\.[A-Za-z0-9]+$/)
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  expected = 200,
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(300000),
  })
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()

  assert.equal(r.status, expected, JSON.stringify(data).slice(-1500))

  return data
}
const account = await request('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const deviceId = 'project-e2e-codex-linux',
  runtimeId = `local_${user.id}_${deviceId}_codex`
const root = base + '/host-home/repos/live-multi-' + randomUUID()
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
const ssh = (...args: string[]) =>
  execFileSync(
    'ssh',
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'manik', args.map(quote).join(' ')],
    { encoding: 'utf8' },
  ).trimEnd()
const repos = ['apps/web', 'services/api']

for (const repo of repos) {
  const path = root + '/' + repo

  ssh(
    'sh',
    '-c',
    'set -eu; d="$1"; mkdir -p "$d"; git -C "$d" init -q -b main; git -C "$d" config user.name "Project E2E"; git -C "$d" config user.email project-e2e@example.test; printf "source root\\n" > "$d/base.txt"; git -C "$d" add base.txt; git -C "$d" commit -qm initial',
    'sh',
    path,
  )
}
const before = repos.map((repo) => ssh('git', '-C', root + '/' + repo, 'rev-parse', 'HEAD'))
const p = await request(
  '/agent/projects',
  { deviceId, rootPath: root, name: 'Live Composite ' + randomUUID().slice(0, 6) },
  'POST',
  201,
)

await request(
  '/agent/projects/' + p.id,
  {
    expectedRevision: p.revision,
    settings: {
      repositoryFolders: repos,
      defaultRuntimeId: runtimeId,
      defaultModel: 'gpt-6.1-sol',
      workspaceMode: 'worktree',
    },
  },
  'PATCH',
)
const id = randomUUID(),
  streamId = randomUUID(),
  messageId = randomUUID(),
  route = '/agent/conversations/' + id,
  w = route + '/project-workspace'

console.log('Actual composite Codex Run:', id, streamId)
const result = await request('/agent/chat', {
  id,
  streamId,
  teamId,
  runtimeId,
  agentRuntime: 'codex',
  initialSessionConfig: { model: 'gpt-6.1-sol', effort: 'low', fast: 'off' },
  workspace: { kind: 'folder', projectId: p.id, path: root, selection: { mode: 'worktree' } },
  messages: [
    {
      id: messageId,
      role: 'user',
      parts: [
        {
          type: 'text',
          text: 'Authorized disposable multi-repository E2E. Working only under your current checkout, create apps/web/live.txt with WEB_LIVE plus newline and services/api/live.txt with API_LIVE plus newline. Commit only apps/web/live.txt in the apps/web Git repo (commit message "fixture live edit"); leave services/api/live.txt uncommitted. Do not access personal files, parent directories, network, Git push, other agents or MCP. Do not edit any other files. Reply MULTI_CODEX_DONE.',
        },
      ],
    },
  ],
})

assert.ok(typeof result === 'string')
let task, run

for (let i = 0; i < 160; i++) {
  task = await request(route)
  run = (await request(w + '/runs')).find((r: any) => r.streamId === streamId)
  if (
    run?.state === 'ready' &&
    task.messages.some(
      (m: any) =>
        m.role === 'assistant' &&
        m.parts.some((p: any) => p.type === 'text' && p.text.includes('MULTI_CODEX_DONE')),
    )
  )
    break
  await Bun.sleep(500)
}
assert.equal(run?.state, 'ready')
assert.ok(
  task.messages.some(
    (m: any) =>
      m.role === 'assistant' &&
      m.parts.some((p: any) => p.type === 'text' && p.text.includes('MULTI_CODEX_DONE')),
  ),
)
const cwd = task.workspace.path

assert.ok(cwd.startsWith(base + '/host-home/.ngertiin/project-worktrees/'))
for (let i = 0; i < repos.length; i++) {
  const repo = repos[i],
    expected = i === 0 ? 'WEB_LIVE' : 'API_LIVE'
  const qry = '?' + new URLSearchParams({ mode: 'run', runId: run.id, repository: repo })
  const diff = await request(w + '/diff' + qry)

  assert.deepEqual(
    diff.files.map((f: any) => f.path),
    ['live.txt'],
  )
  const patch = await request(w + '/diff' + qry + '&path=live.txt')

  assert.ok(patch.patch.includes('+' + expected))
  assert.equal(ssh('cat', cwd + '/' + repo + '/live.txt'), expected)
  assert.equal(ssh('git', '-C', root + '/' + repo, 'rev-parse', 'HEAD'), before[i])
  assert.equal(ssh('git', '-C', root + '/' + repo, 'status', '--porcelain'), '')
}
assert.equal(ssh('git', '-C', cwd + '/apps/web', 'show', 'HEAD:live.txt'), 'WEB_LIVE')
assert.equal(ssh('git', '-C', cwd + '/apps/web', 'status', '--porcelain'), '')
assert.equal(ssh('git', '-C', cwd + '/services/api', 'status', '--porcelain'), '?? live.txt')
await writeFile(
  resolve(evidence, 'live-codex-multi-fixture.json'),
  JSON.stringify({ id, runId: run.id, cwd, projectId: p.id }),
)
console.log(
  'Actual remote Codex edits across two independent Git repositories: committed web file and uncommitted API file, both historical patches and source roots verified.',
)
