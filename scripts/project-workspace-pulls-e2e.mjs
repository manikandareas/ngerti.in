// Actual project API/browser/Computer tunnel. These placeholder GitHub remote
// names are never contacted; an unselected integration must refuse the effect.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'multi-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const request = async (path, body) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  return { status: r.status, data: await r.json() }
}
const account = await request('/auth/me')

assert.equal(account.status, 200)
assert.equal((account.data.user ?? account.data).email, 'project-e2e@example.test')
const detail = await request('/agent/conversations/' + f.sessionId)

assert.equal(detail.status, 200)
assert.equal(detail.data.workspace.path, f.path)
assert.ok(
  f.path.startsWith(resolve(root, 'host-home/.ngertiin/project-worktrees') + '/'),
  'Only a disposable fixture worktree is allowed',
)
const git = (repo, ...args) =>
  execFileSync('git', ['-C', resolve(f.path, repo), ...args], { encoding: 'utf8' }).trimEnd()

git(
  f.repositoryA,
  'config',
  '--replace-all',
  'remote.project-pr-fixture.url',
  'https://fixture-user:fixture-secret@github.com/fixture-owner/fixture-repo.git',
)
git(
  f.repositoryA,
  'config',
  '--replace-all',
  'remote.project-pr-fixture.pushurl',
  'git@github.com:fixture-owner/fixture-fork.git',
)
git(
  f.repositoryB,
  'config',
  '--replace-all',
  'remote.project-pr-ambiguous.url',
  'https://github.com/fixture-owner/fixture-other.git',
)
git(
  f.repositoryB,
  'config',
  '--replace-all',
  'remote.project-pr-ambiguous.pushurl',
  'https://github.com/fixture-owner/fixture-other.git',
)
git(
  f.repositoryB,
  'config',
  '--add',
  'remote.project-pr-ambiguous.pushurl',
  'https://github.com/fixture-owner/fixture-other-two.git',
)
const url = '/agent/conversations/' + f.sessionId + '/project-workspace/pulls'
const first = await request(url + '?repository=' + encodeURIComponent(f.repositoryA))

assert.equal(first.status, 200, JSON.stringify(first.data))
assert.equal(first.data.head, git(f.repositoryA, 'branch', '--show-current'))
assert.equal(first.data.commit, git(f.repositoryA, 'rev-parse', 'HEAD'))
assert.deepEqual(first.data.installations, [])
assert.equal(JSON.stringify(first.data).includes('fixture-secret'), false)
assert.deepEqual(
  first.data.remotes.find((row) => row.name === 'project-pr-fixture'),
  {
    name: 'project-pr-fixture',
    fetch: 'fixture-owner/fixture-repo',
    push: 'fixture-owner/fixture-fork',
  },
)
const second = await request(url + '?repository=' + encodeURIComponent(f.repositoryB))

assert.equal(second.status, 200)
assert.equal(second.data.remotes.find((row) => row.name === 'project-pr-ambiguous').push, null)
assert.ok(!second.data.remotes.some((row) => row.name === 'project-pr-fixture'))
const wrong = await request(url + '?repository=notes')

assert.equal(wrong.status, 409)
const selection = {
  repository: f.repositoryA,
  headRemote: 'project-pr-fixture',
  baseRemote: 'project-pr-fixture',
  installationId: 999999999,
}
const denied = await request(url + '/lookup', selection)

assert.equal(denied.status, 403, JSON.stringify(denied.data))
assert.equal(denied.data.error.code, 'credential_not_selected')
const refused = await request(url + '/create', {
  ...selection,
  expected: {
    head: first.data.head,
    commit: first.data.commit,
    headRepository: 'fixture-owner/fixture-fork',
    headRepositoryId: 101,
    baseRepository: 'fixture-owner/fixture-repo',
    baseRepositoryId: 100,
  },
  operationId: randomUUID(),
  title: 'No external effect fixture',
  body: '',
  base: 'main',
  draft: true,
})

assert.equal(refused.status, 403, JSON.stringify(refused.data))
assert.equal(refused.data.error.code, 'credential_not_selected')
assert.deepEqual(
  (await request(url + '?repository=' + encodeURIComponent(f.repositoryA))).data.operations,
  [],
)
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } }),
  page = await context.newPage()

await context.addCookies([
  {
    name: 'ngertiin_session',
    value: token,
    url: web + '/_workspace',
    httpOnly: true,
    sameSite: 'Strict',
  },
])
try {
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.sessionId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws.getByRole('button', { name: 'PRs', exact: true }).click()
  const repo = ws.getByLabel('Workspace repository', { exact: true })

  await repo.selectOption(f.repositoryA)
  const head = ws.getByLabel('PR push remote', { exact: true })

  await head.waitFor()
  assert.equal(await head.inputValue(), 'project-pr-fixture')
  assert.equal(
    await ws.getByLabel('PR base remote', { exact: true }).inputValue(),
    'project-pr-fixture',
  )
  await ws
    .getByText('Select an accessible GitHub integration in this Task’s credential settings.', {
      exact: true,
    })
    .waitFor()
  assert.equal(
    await ws.getByRole('button', { name: 'Find pull requests', exact: true }).isDisabled(),
    true,
  )
  await page.screenshot({ path: resolve(root, 'project-pr-repository.png') })
  await repo.selectOption(f.repositoryB)
  await ws
    .getByText(
      'Add an unambiguous github.com Git remote to this repository. Local or unsupported remotes cannot create pull requests.',
      { exact: true },
    )
    .waitFor()
  await page.screenshot({ path: resolve(root, 'project-pr-ambiguous.png') })
  console.log(
    'Actual API, Computer and browser: repository-specific PR remote identity, credential redaction, ambiguous remote refusal, and unselected integration denial passed. No GitHub network writes or reads were made.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-pr-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(0, 4000))
  throw error
} finally {
  await browser.close()
}
