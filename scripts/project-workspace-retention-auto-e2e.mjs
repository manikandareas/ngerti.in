// Run after the fixture API restarts, which triggers its normal hourly sweep.
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'retention-auto-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const get = async (path) => {
  const r = await fetch('http://127.0.0.1:8342' + path + '?teamId=' + teamId, {
    headers: { Authorization: 'Bearer ' + token },
  })

  assert.equal(r.status, 200)

  return r.json()
}
const account = await get('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const detail = await get('/agent/conversations/' + f.sessionId)

assert.equal(detail.workspace.path, f.path)
assert.ok(f.path.startsWith(resolve(root, 'host-home/.ngertiin/project-worktrees') + '/'))
const project = await get('/agent/projects/' + f.projectId)

assert.equal(project.settings.cleanupDays, 2)
const route = '/agent/conversations/' + f.sessionId + '/project-workspace/retention'
let state
const deadline = Date.now() + 150000

do {
  state = await get(route)
  if (state.state === 'removed') break
  await new Promise((r) => setTimeout(r, 2000))
} while (Date.now() < deadline)
assert.equal(state.state, 'removed', JSON.stringify(state))
assert.equal(await stat(f.path).catch(() => null), null)
assert.ok(await stat(project.rootPath))
console.log(
  'Actual server startup sweep, opt-in settled task cutoff, retained worktree and preserved project root passed.',
)
