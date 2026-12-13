import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e'),
  f = JSON.parse(await readFile(resolve(root, 'native-multifile-ui-fixture.json'), 'utf8')),
  token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const account = await fetch(api + '/auth/me', {
  headers: { Authorization: 'Bearer ' + token },
}).then((r) => r.json())

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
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
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.sessionId, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  })
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 45000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws.getByRole('button', { name: 'Diffs', exact: true }).click()
  await ws.getByLabel('Diff source', { exact: true }).selectOption('run')
  await ws.getByLabel('Choose run', { exact: true }).selectOption(f.firstRun)
  for (const path of ['base.txt', 'src/committed.ts', 'src/staged.ts', 'src/untracked.bin'])
    await ws.getByRole('button', { name: new RegExp(path.replace('.', '\\.')) }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-native-multifile-diff.png') })
  await ws.getByRole('button', { name: /src\/committed\.ts/ }).click()
  await page.getByText('+export const committed = true', { exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-native-committed-run-diff.png') })
  await page
    .getByRole('dialog', { name: 'src/committed.ts', exact: true })
    .getByRole('button', { name: 'Close modal', exact: true })
    .click()
  await ws.getByLabel('Choose run', { exact: true }).selectOption(f.secondRun)
  await ws.getByRole('button', { name: /interactive\.txt/ }).waitFor()
  assert.equal(await ws.getByRole('button', { name: /src\/committed\.ts/ }).count(), 0)
  await page.screenshot({ path: resolve(root, 'project-native-followup-diff.png') })
  console.log(
    'Actual browser: four-file first Run including committed file and binary; committed patch remains available; second Run shows only its independent file change.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-native-multifile-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-4500))
  throw error
} finally {
  await browser.close()
}
