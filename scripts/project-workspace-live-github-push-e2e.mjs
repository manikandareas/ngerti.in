import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// Explicitly authorized, disposable repository only. The product Git API makes
// the actual stage, commit and push; gh is used for independent read-back.
assert.equal(process.argv[2], 'manikandareas/ngertiin-project-e2e-20261203')
const githubRepository = process.argv[2]
const root = resolve('.dev/project-workspace-e2e')
const taskId = process.argv[3]

assert.match(taskId, /^[a-f0-9-]{36}$/i)
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const request = async (path, body) => {
  const res = await fetch('http://127.0.0.1:8342' + path + '?teamId=' + teamId, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(120_000),
  })
  const data = await res.json()

  assert.equal(res.status, 200, `${path}: ${JSON.stringify(data).slice(0, 800)}`)

  return data
}
const account = await request('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const taskRoute = '/agent/conversations/' + taskId
const detail = await request(taskRoute)
const workspace = detail.workspace
const path = workspace.path

assert.ok(
  path.startsWith(resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/'),
)
const git = (...args) => execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trimEnd()

assert.equal(git('remote', 'get-url', '--push', 'origin'), `git@github.com:${githubRepository}.git`)
const branch = git('branch', '--show-current')

assert.match(branch, /^ngertiin-e2e\/[a-f0-9]+$/)
assert.equal(
  (await readFile(resolve(path, 'project-proof.txt'), 'utf8')).trim(),
  'NGERTIIN-GITHUB-LIVE-E2E',
)
const status = git('status', '--porcelain').split('\n').sort()

assert.deepEqual(status, ['?? project-proof.txt'])
const expectedWorkspace = {
  path: workspace.path,
  computer: workspace.computer,
  workspaceId: workspace.workspaceId,
}
const gitRoute = taskRoute + '/project-workspace/git'
const mutate = async (body) => {
  const input = { ...body, expectedWorkspace, operationId: randomUUID() }
  const result = await request(gitRoute, input)

  assert.equal(result.ok, true)
  assert.deepEqual(await request(gitRoute, input), result)
}

await mutate({ action: 'stage', paths: ['project-proof.txt'] })
await mutate({ action: 'commit', message: 'Verify real Codex Project workspace flow' })
assert.equal(git('status', '--porcelain'), '')
const commit = git('rev-parse', 'HEAD')

await mutate({ action: 'push', remote: 'origin' })
const remoteCommit = execFileSync(
  'gh',
  [
    'api',
    `repos/${githubRepository}/branches/${encodeURIComponent(branch)}`,
    '--jq',
    '.commit.sha',
  ],
  { encoding: 'utf8' },
).trim()

assert.equal(remoteCommit, commit)
await writeFile(
  resolve(root, 'live-github-branch.json'),
  JSON.stringify({
    taskId,
    remote: 'origin',
    githubRepository,
    branch,
    commit,
    base: 'main',
    operationId: randomUUID(),
  }),
)
console.log(
  'Actual Ngertiin Git stage/commit/push and GitHub branch read-back confirmed:',
  githubRepository,
  branch,
  commit,
)
