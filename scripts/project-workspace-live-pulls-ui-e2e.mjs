import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'live-github-pulls-fixture.json'), 'utf8'))

assert.equal(f.githubRepository, 'manikandareas/ngertiin-project-e2e-20261203')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const me = await fetch(api + '/auth/me', { headers: { Authorization: 'Bearer ' + token } }).then(
  (r) => r.json(),
)

assert.equal((me.user ?? me).email, 'project-e2e@example.test')
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })

await context.addCookies([
  {
    name: 'ngertiin_session',
    value: token,
    url: web + '/_workspace',
    httpOnly: true,
    sameSite: 'Strict',
  },
])
const page = await context.newPage()

try {
  const open = async () => {
    const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

    await toggle.waitFor({ timeout: 45000 })
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
    const workspace = page.getByRole('region', { name: 'Workspace', exact: true })

    await workspace.getByRole('button', { name: 'PRs', exact: true }).click()
    const integration = workspace.getByLabel('PR GitHub integration', { exact: true })

    await integration.waitFor({ timeout: 30000 })
    assert.equal(await integration.inputValue(), String(f.installationId))
    await workspace.getByRole('button', { name: 'Find pull requests', exact: true }).click()
    await workspace
      .getByRole('button', { name: '#1 Ngertiin E2E ' + f.operationId, exact: true })
      .waitFor({ timeout: 30000 })
    await workspace.getByText('Draft · → main · Linked', { exact: true }).waitFor()
    await workspace.getByRole('button', { name: 'Review status', exact: true }).click()
    await workspace.getByText(/Checks passed · \d+ checks/).waitFor({ timeout: 30000 })
    await workspace.getByText('manikandareas · Approved', { exact: true }).waitFor()
  }

  await page.goto(web + '/teams/' + teamId + '/agent/' + f.taskId, {
    waitUntil: 'domcontentloaded',
  })
  await open()
  await page.screenshot({ path: resolve(root, 'live-github-pr-ci-review.png') })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await open()
  await page.screenshot({ path: resolve(root, 'live-github-pr-ci-review-reload.png') })
  console.log(
    'Actual browser and fresh reload: linked real PR, passed CI and real reviewer approval visible in Project Workspace.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'live-github-pr-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-4000))
  throw error
} finally {
  await browser.close()
}
