import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('.dev/project-workspace-e2e')
const fixture = JSON.parse(await readFile(resolve(root, 'restore-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const web = 'http://127.0.0.1:8341'
const response = await fetch(api + '/auth/me', { headers: { Authorization: 'Bearer ' + token } })

assert.equal(response.status, 200)
const account = await response.json()

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
assert.equal(await readFile(resolve(fixture.path, 'rewind.txt'), 'utf8'), 'after')
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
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
  await page.goto(web + '/teams/' + teamId + '/agent/' + fixture.sessionId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35_000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const workspace = page.getByRole('region', { name: 'Workspace', exact: true })

  await workspace.getByRole('button', { name: 'Diffs', exact: true }).click()
  await workspace.getByLabel('Diff source', { exact: true }).selectOption('run')
  await workspace.getByLabel('Choose run', { exact: true }).selectOption(fixture.runId)
  const recoveries = workspace.getByRole('button', { name: /Recovery checkpoint/ })
  const originalRecoveryCount = await recoveries.count()

  await workspace.getByRole('button', { name: 'Restore before run', exact: true }).click()
  await page.getByRole('button', { name: 'Preview restore', exact: true }).click()
  await page.getByRole('button', { name: 'Restore files', exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-restore-preview.png') })
  await page.getByRole('button', { name: 'Restore files', exact: true }).click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.equal(await readFile(resolve(fixture.path, 'rewind.txt'), 'utf8'), 'before')
  await assert.rejects(readFile(resolve(fixture.path, 'new.txt')), { code: 'ENOENT' })
  await workspace
    .getByRole('button', { name: /Recovery checkpoint/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Preview restore', exact: true }).click()
  await page.getByRole('button', { name: 'Restore files', exact: true }).click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.equal(await readFile(resolve(fixture.path, 'rewind.txt'), 'utf8'), 'after')
  assert.equal(await readFile(resolve(fixture.path, 'new.txt'), 'utf8'), 'new')
  await page.screenshot({ path: resolve(root, 'project-restore-recovered.png') })
  console.log(
    'Browser restore preview, confirm and recovery checkpoint restored actual Git worktree files; fixture checkpoints, no model provider.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-restore-failure.png') })
  console.error((await page.locator('body').innerText()).slice(0, 3500))
  throw error
} finally {
  await browser.close()
}
