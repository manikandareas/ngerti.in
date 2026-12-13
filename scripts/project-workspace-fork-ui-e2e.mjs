import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const fixture = JSON.parse(await readFile(resolve(root, 'fork-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const web = 'http://127.0.0.1:8341'
const request = async (path) => {
  const res = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    headers: { Authorization: 'Bearer ' + token },
  })

  assert.ok(res.ok, 'API request: ' + res.status)

  return res.json()
}
const account = await request('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const before = await request('/agent/conversations/' + fixture.sourceId)
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  reducedMotion: 'reduce',
})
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
  const project = await request('/agent/projects/' + fixture.projectId)

  await page.goto(web + '/teams/' + teamId + '/agent')
  await page
    .getByRole('button', { name: 'New task', exact: true })
    .first()
    .click({ timeout: 35000 })
  const projectTask = page.getByRole('button', { name: 'New task in ' + project.name, exact: true })
  const composer = page.locator('[role="textbox"][aria-label="Message"]:visible').first()
  const assertStandalone = async () => {
    await projectTask.waitFor({ timeout: 35000 })
    await composer.waitFor({ timeout: 35000 })
    await page.getByLabel('Workspace', { exact: true }).waitFor({ state: 'hidden' })
    assert.equal(await page.getByLabel('Task project', { exact: true }).count(), 0)
    assert.equal(await page.getByText('Use a scratch folder', { exact: true }).count(), 0)
  }

  await assertStandalone()
  await page.screenshot({ path: resolve(root, 'standalone-task-composer.png') })
  await projectTask.click()
  await composer.waitFor({ timeout: 35000 })
  await page.getByText('New task in ' + project.name, { exact: true }).waitFor()
  const checkout = page.getByLabel('Workspace', { exact: true })

  await checkout.selectOption('worktree', { timeout: 35000 })
  assert.equal(await checkout.inputValue(), 'worktree')
  await page.getByLabel('Base reference', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('Task project', { exact: true }).count(), 0)
  await page.screenshot({ path: resolve(root, 'project-task-context.png') })
  await page.getByRole('button', { name: 'New task', exact: true }).first().click()
  await assertStandalone()
  await page.goto(web + '/teams/' + teamId + '/agent/' + fixture.sourceId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const workspace = page.getByRole('region', { name: 'Workspace', exact: true })

  await workspace.getByRole('button', { name: 'Side chat', exact: true }).click()
  await page.getByLabel('Fork workspace', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Create side chat', exact: true }).waitFor()
  assert.equal(await page.getByLabel('Fork workspace', { exact: true }).inputValue(), 'worktree')
  await page.screenshot({ path: resolve(root, 'project-side-chat-draft.png') })
  const wait = page.waitForResponse(
    (res) => res.url().includes('/project-workspace/fork') && res.request().method() === 'POST',
  )

  await page.getByRole('button', { name: 'Create side chat', exact: true }).click()
  const response = await wait

  assert.equal(response.status(), 200)
  const fork = await response.json()

  assert.notEqual(fork.workspace.path, before.workspace.path)
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const panes = page.locator('[data-workspace-split-pane]')

  await panes.nth(1).waitFor({ timeout: 25000 })
  const sourcePane = panes.filter({
    has: page.getByText('Workspace: ' + before.workspace.path.split('/').at(-1), { exact: true }),
  })
  const sidePane = panes.filter({
    has: page.getByText('Workspace: ' + fork.workspace.path.split('/').at(-1), { exact: true }),
  })

  await sourcePane.waitFor()
  await sidePane.waitFor()
  const sideToggle = sidePane.getByRole('button', { name: 'Toggle task summary', exact: true })

  if ((await sideToggle.getAttribute('aria-pressed')) !== 'true') await sideToggle.click()
  await sidePane.getByText('Portable side chat', { exact: true }).waitFor()
  await sidePane.getByRole('button', { name: 'Open source task', exact: true }).waitFor()
  const detail = await request('/agent/conversations/' + fork.sessionId)

  assert.equal(detail.projectFork.sourceSessionId, fixture.sourceId)
  assert.equal(detail.projectFork.kind, 'side-chat')
  assert.equal(
    (await request('/agent/conversations/' + fixture.sourceId)).messages.length,
    before.messages.length,
  )
  await page.screenshot({ path: resolve(root, 'project-side-chat-split.png') })
  console.log(
    'Browser standalone Task draft has no directory controls, Project Task inherits its workspace, and side chat opened an independent worktree; source linked and unchanged.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-side-chat-failure.png') })
  console.error((await page.locator('body').innerText()).slice(0, 4000))
  throw error
} finally {
  await browser.close()
}
