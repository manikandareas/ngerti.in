import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'live-harness-switch-result.json'), 'utf8'))

assert.equal(f.secondaryProvider, 'pi')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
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
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.id, { waitUntil: 'domcontentloaded' })
  await page
    .getByText(/CODEX_SWITCH_PROOF/)
    .last()
    .waitFor({ timeout: 45000 })
  await page
    .getByText(/PI_SWITCH_PROOF/)
    .last()
    .waitFor({ timeout: 45000 })
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const workspace = page.getByRole('region', { name: 'Workspace', exact: true })

  await workspace.getByRole('button', { name: 'Diffs', exact: true }).click()
  await workspace.getByLabel('Diff source', { exact: true }).selectOption('run')
  const pick = workspace.getByLabel('Choose run', { exact: true })

  for (const [run, file, proof, screenshot] of [
    [f.codexRun, 'project-proof.txt', 'NGERTIIN-GITHUB-LIVE-E2E', 'live-pair-codex-run.png'],
    [f.secondaryRun, 'harness-proof.txt', 'PI_SWITCH_PROOF', 'live-pair-pi-run.png'],
  ]) {
    await pick.selectOption(run)
    await workspace.getByRole('button', { name: new RegExp(file.replace('.', '\\.')) }).click()
    await page.getByText('+' + proof, { exact: true }).waitFor({ timeout: 30000 })
    await page.screenshot({ path: resolve(root, screenshot) })
    await page.keyboard.press('Escape')
    await page.getByText('+' + proof, { exact: true }).waitFor({ state: 'hidden' })
  }
  console.log(
    'Actual browser: persisted Codex and Pi replies and distinct historical Run patches in the same Task.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'live-pair-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-3500))
  throw error
} finally {
  await browser.close()
}
