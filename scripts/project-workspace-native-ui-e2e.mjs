import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'native-run-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const res = await fetch(api + '/auth/me?teamId=' + teamId, {
  headers: { Authorization: 'Bearer ' + token },
})

assert.equal(res.status, 200)
const account = await res.json()

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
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
const openDiffs = async (sid) => {
  await page.goto(web + '/teams/' + teamId + '/agent/' + sid)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws.getByRole('button', { name: 'Diffs', exact: true }).click()
  await ws.getByLabel('Diff source', { exact: true }).selectOption('run')

  return ws
}
const run = async (ws, id) => ws.getByLabel('Choose run', { exact: true }).selectOption(id)
const recoveredText = 'End checkpoint recovered later · may include edits after the run.'
const observedText = 'Runtime observation · earlier edits may be missing. Review only.'
const review = async (ws, name, patch, screenshot) => {
  await ws.getByRole('button', { name: new RegExp(name.replace('.', '\\.')) }).click()
  await page.getByText(patch, { exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, screenshot) })
  await page
    .getByRole('dialog', { name, exact: true })
    .getByRole('button', { name: 'Close modal', exact: true })
    .click()
}

try {
  let ws = await openDiffs(f.firstId)

  await run(ws, f.observedId)
  await ws.getByText(observedText, { exact: true }).waitFor()
  assert.equal(await ws.getByRole('button', { name: 'Restore before run', exact: true }).count(), 0)
  assert.equal(await ws.getByRole('button', { name: 'Restore after run', exact: true }).count(), 0)
  await review(ws, 'runtime.txt', '+runtime observed edit', 'project-runtime-observed-diff.png')
  await run(ws, f.recoveryId)
  await ws.getByText(recoveredText, { exact: true }).waitFor()
  await ws.getByText(observedText, { exact: true }).waitFor()
  assert.equal(await ws.getByRole('button', { name: 'Restore before run', exact: true }).count(), 0)
  assert.equal(await ws.getByRole('button', { name: 'Restore after run', exact: true }).count(), 0)
  await review(ws, 'runtime.txt', '+runtime recovery edit', 'project-runtime-recovered-diff.png')
  ws = await openDiffs(f.secondId)
  await run(ws, f.interactiveId)
  await ws.getByText(recoveredText, { exact: true }).waitFor()
  await ws.getByRole('button', { name: 'Restore before run', exact: true }).waitFor()
  assert.equal(await ws.getByRole('button', { name: 'Restore after run', exact: true }).count(), 0)
  await review(
    ws,
    'interactive-recovery.txt',
    '+fixture interactive partial',
    'project-interactive-recovered-diff.png',
  )
  console.log(
    'Actual browser: runtime-origin diffs, recovery disclosure, and exact restore validity for observed and before-prompt checkpoints.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-native-run-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-5500))
  throw error
} finally {
  await browser.close()
}
