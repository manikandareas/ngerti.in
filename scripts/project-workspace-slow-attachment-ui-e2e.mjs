import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'slow-attachment-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const account = await fetch(api + '/auth/me', {
  headers: { Authorization: 'Bearer ' + token },
}).then((r) => r.json())

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const status = async () => {
  const r = await fetch(
    api + '/agent/conversations/' + f.sessionId + '/project-workspace/operation?teamId=' + teamId,
    { headers: { Authorization: 'Bearer ' + token } },
  )

  assert.equal(r.status, 200)

  return r.json()
}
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
const page = await context.newPage(),
  destination = 'assets/large-ui-' + randomUUID().slice(0, 8) + '.bin'
const open = async () => {
  await page
    .locator(`[data-message-id="${f.messageId}"]`)
    .getByRole('button', { name: 'Save to workspace', exact: true })
    .click({ timeout: 35000 })
  const dialog = page.getByRole('dialog', { name: 'Save attachment to workspace' })

  await dialog.waitFor()

  return dialog
}
const progress = (dialog) =>
  dialog.getByRole('progressbar', { name: 'Attachment transfer progress' })

try {
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.sessionId)
  let dialog = await open()

  await dialog.getByLabel('Attachment', { exact: true }).selectOption({ label: 'large.bin' })
  await dialog.getByLabel('Workspace file path', { exact: true }).fill(destination)
  await dialog.getByRole('button', { name: 'Save file', exact: true }).click()
  await progress(dialog).waitFor({ timeout: 30000 })
  await page.waitForFunction(
    () =>
      Number(globalThis.document.querySelector('progress[aria-label="Attachment transfer progress"]')?.getAttribute('value')) > 0,
  )
  const first = await status()

  assert.ok(first?.operationId)
  assert.equal(
    await stat(resolve(f.cwd, destination)).then(
      () => true,
      () => false,
    ),
    false,
  )
  await page.screenshot({ path: resolve(root, 'project-attachment-slow-progress.png') })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.reload()
  dialog = await open()
  await progress(dialog).waitFor({ timeout: 30000 })
  assert.equal(
    await dialog.getByLabel('Workspace file path', { exact: true }).inputValue(),
    destination,
  )
  assert.equal((await status()).operationId, first.operationId)
  await page.screenshot({ path: resolve(root, 'project-attachment-slow-resumed.png') })
  await dialog.waitFor({ state: 'hidden', timeout: 120000 })
  const bytes = await readFile(resolve(f.cwd, destination))

  assert.equal(bytes.length, f.size)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), f.revision)
  assert.equal(
    await stat(resolve(f.projectPath, destination)).then(
      () => true,
      () => false,
    ),
    false,
  )
  console.log(
    'Actual Brave: slow transfer progress, close/reload/reopen same operation, exact bytes published once in managed checkout.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-attachment-slow-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-5000))
  throw error
} finally {
  await browser.close()
}
