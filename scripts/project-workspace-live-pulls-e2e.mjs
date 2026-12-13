import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'

// Read-only by default. Only --execute may create a draft PR, against a named
// disposable repo and an already explicitly pushed, exact fixture commit.
const [file, mode, ...extra] = process.argv.slice(2)

assert.ok(
  file && (!mode || mode === '--execute') && !extra.length,
  'Usage: node scripts/project-workspace-live-pulls-e2e.mjs <fixture.json> [--execute]',
)
const f = JSON.parse(await readFile(file, 'utf8'))
const {
  taskId,
  repository,
  remote,
  githubRepository,
  installationId,
  branch,
  commit,
  base,
  operationId,
} = f

assert.ok(taskId && remote && base && base !== branch)
assert.match(githubRepository, /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/)
assert.match(branch, /^ngertiin-e2e\/[A-Za-z0-9._/-]+$/)
assert.match(commit, /^[a-f0-9]{40}$/)
assert.match(operationId, /^[a-f0-9-]{36}$/i)
assert.ok(Number.isSafeInteger(installationId) && installationId > 0)

const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const request = async (path, body) => {
  const response = await fetch(
    'http://127.0.0.1:8342' + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId,
    {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(90_000),
    },
  )
  const result = await response.json()

  assert.equal(response.status, 200, `${path}: ${result.error?.code ?? response.status}`)

  return result
}
const account = await request('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const route = '/agent/conversations/' + encodeURIComponent(taskId)
const detail = await request(route)

assert.ok(
  ['host-home', 'real-codex-mac/host-home'].some((home) =>
    detail.workspace.path.startsWith(resolve(root, home, '.ngertiin/project-worktrees') + '/'),
  ),
  'Only the isolated local fixture Computer is allowed.',
)
const path = route + '/project-workspace/pulls'
const local = await request(
  path + (repository ? '?repository=' + encodeURIComponent(repository) : ''),
)

assert.ok(
  local.installations.some((row) => row.id === installationId),
  'No selected GitHub integration for this fixture Task; no provider request was made.',
)
assert.equal(local.head, branch)
assert.equal(local.commit, commit)
assert.equal(local.dirty, false)
const chosen = local.remotes.find((row) => row.name === remote)

assert.ok(
  chosen &&
    chosen.fetch?.toLowerCase() === githubRepository.toLowerCase() &&
    chosen.push?.toLowerCase() === githubRepository.toLowerCase(),
  'The selected fetch/push remote must both match the named disposable repository.',
)
const selection = {
  ...(repository ? { repository } : {}),
  headRemote: remote,
  baseRemote: remote,
  installationId,
}
const lookup = () => request(path + '/lookup', selection)
const found = await lookup()

assert.equal(found.target.head, branch)
assert.equal(found.target.commit, commit)
assert.equal(found.target.headRepository.toLowerCase(), githubRepository.toLowerCase())
assert.equal(found.target.baseRepository.toLowerCase(), githubRepository.toLowerCase())
assert.equal(found.target.headRepositoryId, found.target.baseRepositoryId)
assert.equal(found.baseWritable, true)
assert.equal(found.dirty, false)
assert.equal(found.truncated, false)
console.log('Read-only preflight:', {
  repository: githubRepository,
  branch,
  commit,
  pushed: found.pushed,
  existing: found.pulls.length,
})
if (!mode) process.exit(0)

assert.equal(
  found.pushed,
  true,
  'Push this exact disposable branch explicitly through the Task Git panel first.',
)
const title = `Ngertiin E2E ${operationId}`

assert.ok(
  found.pulls.every(
    (pull) => pull.title === title && pull.base === base && pull.headCommit === commit,
  ),
  'The disposable branch already has an unrelated pull request.',
)
const input = {
  ...selection,
  expected: found.target,
  operationId,
  title,
  body: 'Disposable Ngertiin Project workspace E2E fixture.',
  base,
  draft: true,
}
const created = await request(path + '/create', input)

assert.ok(
  ['created', 'reconciled'].includes(created.confirmation),
  'The test must confirm a new PR operation, not adopt an unrelated PR.',
)
assert.equal(created.linkPending, false)
assert.ok(created.resource?.id)
const number = created.pull.number

for (const result of [
  await request(path + '/create', input),
  await request(path + '/reconcile', { operationId }),
]) {
  assert.equal(result.operationId, operationId)
  assert.equal(result.pull.number, number)
  assert.equal(result.resource?.id, created.resource.id)
  assert.equal(result.headChanged, false)
}
const after = await lookup()

assert.equal(after.truncated, false)
assert.deepEqual(
  after.pulls.map((pull) => pull.number),
  [number],
)
assert.equal(after.pulls[0].linkedResourceId, created.resource.id)
const deadline = Date.now() + 10 * 60_000

while (true) {
  const view = await request(path + '/inspect', { ...selection, expected: found.target, number })

  assert.equal(view.number, number)
  assert.equal(view.title, title)
  assert.equal(view.headCommit, commit)
  assert.equal(view.base, base)
  assert.equal(view.linkedResourceId, created.resource.id)
  assert.ok(Array.isArray(view.reviews), 'GitHub review listing must be available.')
  console.log('Actual GitHub PR:', {
    url: view.url,
    ci: view.ci,
    checks: view.checkCount,
    statuses: view.statusCount,
    reviews: view.reviews.length,
  })
  if (['passed', 'failed'].includes(view.ci)) {
    assert.ok(view.checkCount + view.statusCount > 0)
    break
  }
  assert.ok(
    Date.now() < deadline,
    'No terminal real CI result observed; leave acceptance open and rerun the same operation.',
  )
  await setTimeout(15_000)
}
