import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'retention-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
const request = async (path) => {
  const response = await fetch(api + path + '?teamId=' + teamId, { headers })

  assert.equal(response.status, 200)

  return response.json()
}
const account = await request('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
assert.ok(f.path.startsWith(resolve(root, 'host-home/.ngertiin/project-worktrees') + '/'))
assert.equal((await request('/agent/conversations/' + f.sessionId)).workspace.path, f.path)
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
const page = await context.newPage()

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

  await ws.getByRole('button', { name: 'Preview worktree cleanup', exact: true }).click()
  const confirm = ws.getByRole('button', { name: 'Confirm worktree cleanup', exact: true })

  await confirm.waitFor({ timeout: 45000 })
  const disclosures = ws.getByText('Full path', { exact: true })

  assert.equal(await disclosures.count(), f.repositories.length)
  for (const [index, repo] of f.repositories.entries()) {
    await disclosures.nth(index).click()
    await ws.getByText(repo.path, { exact: true }).waitFor()
    await disclosures.nth(index).click()
  }
  const regionBounds = await ws.boundingBox()
  const buttonBounds = await confirm.boundingBox()

  assert.ok(
    buttonBounds.x + buttonBounds.width <= regionBounds.x + regionBounds.width + 1,
    'Preview must stay within Workspace panel',
  )
  await page.screenshot({ path: resolve(root, 'project-retention-preview.png') })
  await confirm.click()
  const recreate = ws.getByRole('button', { name: 'Recreate workspace', exact: true })

  await recreate.waitFor({ timeout: 45000 })
  assert.equal(await stat(f.path).catch(() => null), null)
  await ws
    .getByText('Workspace retained. Branches and task history are preserved.', { exact: true })
    .waitFor()
  assert.equal(await ws.getByRole('button', { name: 'Terminal', exact: true }).count(), 0)
  assert.equal(
    await page.getByRole('button', { name: 'Recreate workspace', exact: true }).count(),
    2,
  )
  await page.screenshot({ path: resolve(root, 'project-retention-removed.png') })
  for (const repo of f.repositories)
    assert.equal(
      execFileSync('git', ['-C', repo.sourcePath, 'rev-parse', 'refs/heads/' + repo.branch], {
        encoding: 'utf8',
      }).trim(),
      repo.commit,
    )
  await recreate.click()
  await ws
    .getByRole('button', { name: 'Preview worktree cleanup', exact: true })
    .waitFor({ timeout: 45000 })
  for (const repo of f.repositories)
    assert.equal(
      execFileSync('git', ['-C', repo.path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      repo.commit,
    )
  assert.equal(
    (await request('/agent/conversations/' + f.sessionId + '/project-workspace/retention')).state,
    'ready',
  )
  await page.screenshot({ path: resolve(root, 'project-retention-recreated.png') })
  console.log(
    'Actual browser/API/Computer: composite preview, removal of both worktrees, preserved branches, explicit recreation and restored tool availability passed.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-retention-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(0, 4000))
  throw error
} finally {
  await browser.close()
}
