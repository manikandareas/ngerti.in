import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const me = await fetch(api + '/auth/me', { headers: { Authorization: 'Bearer ' + token } }).then(
  (r) => r.json(),
)

assert.equal((me.user ?? me).email, 'project-e2e@example.test')
const [id, run, stem, changed, platform] = process.argv.slice(2)

assert.ok(id && run && stem && changed && ['mac', 'linux'].includes(platform))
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
  await page.goto(web + '/teams/' + teamId + '/agent/' + id, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  })
  await page.getByText('LIVE_CODEX_DONE', { exact: true }).last().waitFor({ timeout: 45000 })
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 45000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws.getByRole('button', { name: 'Diffs', exact: true }).click()
  await ws.getByLabel('Diff source', { exact: true }).selectOption('run')
  await ws.getByLabel('Choose run', { exact: true }).selectOption(run)
  await ws.getByRole('button', { name: new RegExp(stem + '\\.txt') }).waitFor()
  await ws.getByRole('button', { name: new RegExp('nested/' + stem + '\\.ts') }).waitFor()
  await page.screenshot({ path: resolve(root, 'live-codex-' + platform + '-diff.png') })
  await ws.getByRole('button', { name: new RegExp(stem + '\\.txt') }).click()
  await page.getByText('+' + changed, { exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'live-codex-' + platform + '-patch.png') })
  console.log(
    'Actual browser: completed GPT-6.1 Sol response and two-file native Run diff with actual patch on ' +
      platform,
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'live-codex-' + platform + '-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-3500))
  throw error
} finally {
  await browser.close()
}
