import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const fixture = JSON.parse(await readFile(resolve(root, 'attachment-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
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
const filename = 'ui-note-' + randomUUID().slice(0, 8) + '.txt'
const destination = 'assets/' + filename

try {
  await page.goto(web + '/teams/' + teamId + '/agent/' + fixture.sessionId)
  const source = page.locator(`[data-message-id="${fixture.messageId}"]`)

  await source
    .getByRole('button', { name: 'Save to workspace', exact: true })
    .click({ timeout: 35000 })
  const dialog = page.getByRole('dialog', { name: 'Save attachment to workspace' })

  await dialog.getByLabel('Attachment', { exact: true }).selectOption({ label: 'notes.txt' })
  const path = dialog.getByLabel('Workspace file path', { exact: true })

  await path.fill('README.md')
  await dialog.getByRole('button', { name: 'Save file', exact: true }).click()
  await dialog
    .getByRole('alert')
    .getByText('A file already exists at this destination. Choose a new path.')
    .waitFor()
  assert.equal(await readFile(resolve(fixture.path, 'README.md'), 'utf8'), 'preserve root\n')
  await path.fill(destination)
  await page.screenshot({ path: resolve(root, 'project-attachment-import.png') })
  await dialog.getByRole('button', { name: 'Save file', exact: true }).click()
  await dialog.waitFor({ state: 'hidden', timeout: 45000 })
  assert.equal(await readFile(resolve(fixture.path, destination), 'utf8'), fixture.initialText)
  assert.equal(
    await stat(resolve(fixture.projectPath, destination)).then(
      () => true,
      () => false,
    ),
    false,
  )
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const workspace = page.getByRole('region', { name: 'Workspace', exact: true })

  await workspace.getByRole('button', { name: 'Files', exact: true }).click()
  await workspace.getByRole('button', { name: 'assets', exact: true }).click()
  await workspace.getByRole('button', { name: filename, exact: true }).click()
  const editor = page.getByRole('dialog', { name: destination, exact: true })

  await editor.getByRole('button', { name: 'Reference in chat', exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-attachment-editor.png') })
  await editor.getByRole('button', { name: 'Reference in chat', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  const composer = page
    .locator('[contenteditable="true"]')
    .filter({ hasText: JSON.stringify(destination) })

  await composer.waitFor()
  assert.ok((await composer.textContent()).includes(JSON.stringify(destination)))
  await page.screenshot({ path: resolve(root, 'project-attachment-referenced.png') })
  console.log(
    'Actual rendered Brave UI: chat attachment copied into the selected worktree, existing file protected, saved file opened and referenced in chat.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-attachment-ui-failure.png') })
  throw error
} finally {
  await browser.close()
}
