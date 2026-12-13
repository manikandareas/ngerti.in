import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile, stat, symlink } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(process.env.PROJECT_E2E_DIR ?? '.dev/project-workspace-e2e')
const api = process.env.PROJECT_E2E_API ?? 'http://127.0.0.1:8342'

assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/)
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()

async function request(path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const json = response.headers.get('content-type')?.includes('json')

  if (!json) await response.body?.cancel()

  return { status: response.status, data: json ? await response.json() : null }
}
const { data: account } = await request('/auth/me')
const user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const deviceId = 'project-e2e-mac'
const fixture = resolve(root, 'folders', 'checkout-e2e-' + randomUUID())
const { status, data: project } = await request('/agent/projects/provision', {
  deviceId,
  rootPath: fixture,
  mode: 'clone',
  source: resolve(root, 'folders/demo'),
  operationId: randomUUID(),
})

assert.equal(status, 201)
const options = '/agent/projects/' + project.id + '/checkouts'
const git = (path, ...args) =>
  execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trim()
const originalCommit = git(fixture, 'rev-parse', 'HEAD')
const originalStatus = git(fixture, 'status', '--porcelain')
const route = (id) => '/agent/conversations/' + id
const makeBody = (selection, computer = deviceId) => ({
  id: randomUUID(),
  streamId: randomUUID(),
  teamId,
  runtimeId: 'local_' + user.id + '_' + computer + '_codex',
  workspace: { kind: 'folder', path: project.rootPath, projectId: project.id, selection },
  messages: [
    {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'Workspace preparation fixture only' }],
    },
  ],
})
const launch = async (body) => {
  const result = await request('/agent/chat', body)

  assert.equal(result.status, 200, JSON.stringify(result.data))
  const detail = (await request(route(body.id))).data

  assert.equal(detail.workspace.state, 'ready')
  assert.equal(detail.messages.filter((message) => message.role === 'user').length, 1)

  return detail.workspace
}
const firstBody = makeBody({ mode: 'worktree', baseRef: 'refs/heads/main' })
const secondBody = makeBody({ mode: 'worktree', baseRef: 'HEAD' })
const [first, second] = await Promise.all([launch(firstBody), launch(secondBody)])

assert.notEqual(first.path, second.path)
assert.notEqual(first.workspaceId, second.workspaceId)
assert.equal(git(first.path, 'rev-parse', 'HEAD'), originalCommit)
assert.equal(git(second.path, 'rev-parse', 'HEAD'), originalCommit)

const retry = await launch(firstBody)

assert.equal(retry.workspaceId, first.workspaceId)
assert.equal(retry.path, first.path)
const shared = await launch(makeBody({ mode: 'existing', path: first.path }))

assert.equal(shared.workspaceId, first.workspaceId)
const main = await launch(makeBody({ mode: 'root' }))

assert.equal(main.path, project.rootPath)
assert.equal(main.workspaceId, project.id)

// Real independent Git checkouts, edited directly by the test, not by model providers.
await Promise.all([
  writeFile(resolve(first.path, 'first.txt'), 'first workspace\n'),
  writeFile(resolve(second.path, 'second.txt'), 'second workspace\n'),
])
assert.equal(git(first.path, 'status', '--porcelain'), '?? first.txt')
assert.equal(git(second.path, 'status', '--porcelain'), '?? second.txt')
assert.equal(git(fixture, 'status', '--porcelain'), originalStatus)
assert.equal(git(fixture, 'rev-parse', 'HEAD'), originalCommit)
assert.ok((await stat(resolve(first.path, '.git'))).isFile())
const currentOptions = (await request(options)).data

assert.equal(currentOptions.worktrees.length, 3)
const gitPath = route(firstBody.id) + '/project-workspace'
const mutate = (input, operationId = randomUUID()) =>
  request(gitPath + '/git', { ...input, operationId })
const firstGit = await request(gitPath + '/git')

assert.equal(firstGit.status, 200, JSON.stringify(firstGit.data))
assert.equal(firstGit.data.available, true)
assert.ok(firstGit.data.history.some((commit) => commit.commit === originalCommit))
assert.ok(firstGit.data.files.some((file) => file.path === 'first.txt' && file.index === '?'))
assert.ok(!firstGit.data.files.some((file) => file.path === 'second.txt'))
const currentDiff = await request(gitPath + '/diff?mode=working')

assert.equal(currentDiff.status, 200, JSON.stringify(currentDiff.data))
assert.ok(currentDiff.data.files.some((file) => file.path === 'first.txt'))
const untrackedPatch = await request(gitPath + '/diff?mode=working&path=first.txt')

assert.equal(untrackedPatch.status, 200, JSON.stringify(untrackedPatch.data))
assert.ok(untrackedPatch.data.patch.includes('+first workspace'))
const stageOperation = randomUUID()

assert.equal((await mutate({ action: 'stage', paths: ['first.txt'] }, stageOperation)).status, 200)
assert.equal((await mutate({ action: 'stage', paths: ['first.txt'] }, stageOperation)).status, 200)
await writeFile(resolve(first.path, 'first.txt'), 'first workspace\nmore edits\n')
const stage = await request(gitPath + '/diff?mode=staged&path=first.txt')

assert.equal(stage.status, 200, JSON.stringify(stage.data))
assert.ok(stage.data.patch.includes('+first workspace'))
assert.ok(!stage.data.patch.includes('+more edits'))
const unstaged = await request(gitPath + '/diff?mode=unstaged&path=first.txt')

assert.equal(unstaged.status, 200)
assert.ok(unstaged.data.patch.includes('+more edits'))
const commitDiff = await request(gitPath + '/diff?mode=commit&commit=' + originalCommit)

assert.equal(commitDiff.status, 200, JSON.stringify(commitDiff.data))
assert.ok(commitDiff.data.files.length)
assert.equal((await request(gitPath + '/diff?mode=working&path=../outside')).status, 400)
await writeFile(resolve(first.path, 'first.txt'), 'first workspace\n')
assert.equal((await mutate({ action: 'unstage', paths: ['first.txt'] })).status, 200)
assert.equal(git(first.path, 'status', '--porcelain'), '?? first.txt')
git(first.path, 'branch', 'fixture-review', originalCommit)
const blocked = await mutate({ action: 'switch', branch: 'fixture-review' })

assert.equal(blocked.status, 409, JSON.stringify(blocked.data))
assert.equal(blocked.data.error.code, 'project_checkout_dirty')
assert.equal((await mutate({ action: 'stage', paths: ['first.txt'] })).status, 200)
git(first.path, 'config', 'user.name', 'Project E2E')
git(first.path, 'config', 'user.email', 'project-e2e@example.test')
assert.equal(
  (await mutate({ action: 'commit', message: 'Project workspace fixture commit' })).status,
  200,
)
const branch = git(first.path, 'branch', '--show-current')
const committed = git(first.path, 'rev-parse', 'HEAD')

assert.notEqual(committed, originalCommit)
const branchDiff = await request(gitPath + '/diff?mode=branch')

assert.equal(branchDiff.status, 200, JSON.stringify(branchDiff.data))
assert.ok(branchDiff.data.files.some((file) => file.path === 'first.txt'))
assert.equal((await mutate({ action: 'switch', branch: 'fixture-review' })).status, 200)
assert.equal(git(first.path, 'branch', '--show-current'), 'fixture-review')
assert.equal((await mutate({ action: 'switch', branch })).status, 200)
const bare = resolve(root, 'folders', 'bare-' + randomUUID())

execFileSync('git', ['init', '--bare', '-q', bare])
git(first.path, 'remote', 'add', 'fixture-remote', bare)
assert.equal((await mutate({ action: 'push', remote: 'fixture-remote' })).status, 200)
assert.equal(git(bare, 'rev-parse', 'refs/heads/' + branch), committed)
const peer = bare + '-peer'

execFileSync('git', ['clone', '-q', '--branch', branch, bare, peer])
git(peer, 'config', 'user.name', 'Project E2E')
git(peer, 'config', 'user.email', 'project-e2e@example.test')
await writeFile(resolve(peer, 'remote.txt'), 'local remote update\n')
git(peer, 'add', 'remote.txt')
git(peer, 'commit', '-qm', 'Remote fixture update')
git(peer, 'push', 'origin', branch)
assert.equal((await mutate({ action: 'pull', remote: 'fixture-remote' })).status, 200)
assert.equal(await readFile(resolve(first.path, 'remote.txt'), 'utf8'), 'local remote update\n')
assert.equal(git(first.path, 'rev-parse', 'HEAD'), git(peer, 'rev-parse', 'HEAD'))
const files = await request(gitPath + '/files?path=')

assert.equal(files.status, 200, JSON.stringify(files.data))
assert.ok(files.data.entries.some((entry) => entry.name === 'first.txt'))
assert.ok(!files.data.entries.some((entry) => entry.name === '.git'))
const found = await request(gitPath + '/search?query=first.txt')

assert.equal(found.status, 200)
assert.ok(found.data.entries.some((entry) => entry.path === 'first.txt'))
const preview = await request(gitPath + '/file?path=first.txt')

assert.equal(preview.status, 200, JSON.stringify(preview.data))
assert.equal(preview.data.text, 'first workspace\n')
const edit = {
  operationId: randomUUID(),
  path: 'first.txt',
  expectedRevision: preview.data.revision,
  text: 'edited from workspace\n',
}
const edited = await request(gitPath + '/file', edit)

assert.equal(edited.status, 200, JSON.stringify(edited.data))
assert.equal((await request(gitPath + '/file', edit)).status, 200)
assert.equal(await readFile(resolve(first.path, 'first.txt'), 'utf8'), 'edited from workspace\n')
const stale = await request(gitPath + '/file', {
  ...edit,
  operationId: randomUUID(),
  text: 'stale overwrite',
})

assert.equal(stale.status, 409, JSON.stringify(stale.data))
assert.equal(stale.data.error.code, 'project_file_changed')
assert.equal(
  (
    await request(gitPath + '/file', {
      operationId: randomUUID(),
      path: 'first.txt',
      expectedRevision: edited.data.revision,
      text: 'first workspace\n',
    })
  ).status,
  200,
)
assert.equal(
  (
    await request(gitPath + '/file', {
      operationId: randomUUID(),
      path: 'created.txt',
      expectedRevision: null,
      text: 'new file\n',
    })
  ).status,
  200,
)
const outside = resolve(root, 'folders', 'outside-' + randomUUID() + '.txt')

await writeFile(outside, 'not in the task worktree\n')
await symlink(outside, resolve(first.path, 'outside-link'))
assert.equal((await request(gitPath + '/file?path=outside-link')).status, 403)
assert.equal((await request(gitPath + '/file?path=.git')).status, 400)
await writeFile(resolve(first.path, 'binary.dat'), new Uint8Array([0, 1, 255]))
const binary = await request(gitPath + '/file?path=binary.dat')

assert.equal(binary.status, 200)
assert.equal(binary.data.binary, true)
assert.equal(binary.data.editable, false)
const organizationPath = route(firstBody.id) + '/project-organization'
const organize = (changes) => request(organizationPath, changes, 'PATCH')
const settled = await organize({
  settled: true,
  snoozedUntil: new Date(Date.now() + 60_000).toISOString(),
})

assert.equal(settled.status, 200, JSON.stringify(settled.data))
assert.ok(settled.data.projectOrganization.settledAt)
assert.ok(settled.data.projectOrganization.snoozedUntil)
const reopened = await organize({ settled: false, snoozedUntil: null })

assert.equal(reopened.status, 200)
assert.equal(reopened.data.projectOrganization.settledAt, null)
const ungrouped = await organize({ projectId: null })

assert.equal(ungrouped.status, 200, JSON.stringify(ungrouped.data))
assert.equal(ungrouped.data.workspace.projectId, undefined)
assert.equal(ungrouped.data.workspace.path, first.path)
const search =
  '/agent/conversations?scope=mine&projectId=' + project.id + '&search=Workspace%20preparation'

assert.equal(
  (await request(search)).data.conversations.some((task) => task.sessionId === firstBody.id),
  false,
)
const regrouped = await organize({ projectId: project.id })

assert.equal(regrouped.status, 200, JSON.stringify(regrouped.data))
assert.equal(regrouped.data.workspace.workspaceId, first.workspaceId)
assert.ok(
  (await request(search)).data.conversations.some((task) => task.sessionId === firstBody.id),
)
assert.equal(await readFile(resolve(first.path, 'first.txt'), 'utf8'), 'first workspace\n')

const invalid = makeBody({ mode: 'worktree', baseRef: 'refs/heads/definitely-missing' })
const failure = await request('/agent/chat', invalid)

assert.equal(failure.status, 409)
const failedTask = (await request(route(invalid.id))).data

assert.equal(failedTask.workspace.state, 'failed')
assert.equal(failedTask.messages.filter((message) => message.role === 'user').length, 1)
assert.equal((await request('/agent/chat', invalid)).status, 409)
assert.equal(
  (await request(route(invalid.id))).data.messages.filter((message) => message.role === 'user')
    .length,
  1,
)
assert.equal((await request(options)).data.worktrees.length, 3)
const wrong = await request('/agent/chat', makeBody({ mode: 'root' }, 'project-e2e-second'))

assert.equal(wrong.status, 409)
assert.equal(wrong.data.error.code, 'project_computer_mismatch')
// Repair the missing base reference so the browser can retry the exact saved prompt.
git(fixture, 'branch', 'definitely-missing', originalCommit)
await writeFile(
  resolve(root, 'failed-preparation-fixture.json'),
  JSON.stringify({
    sessionId: invalid.id,
    messageId: invalid.messages[0].id,
    projectId: project.id,
    projectName: project.name,
    workspaceSessionId: firstBody.id,
    workspacePath: first.path,
  }),
)
console.log(
  'Real API + Mongo + host tunnel: concurrent distinct worktrees, same-ID retry, shared existing checkout, current checkout, independent file changes, task organization/search/detach without file loss, failed preparation with durable prompt, and wrong-computer rejection passed. No provider turns executed.',
)
