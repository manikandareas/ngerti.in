import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'runtime-move-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const request = async (path) => {
  const r = await fetch(api + path + '?teamId=' + teamId, {
    headers: { Authorization: 'Bearer ' + token },
  })

  assert.equal(r.status, 200)

  return r.json()
}
const account = await request('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const route = '/agent/conversations/' + f.sessionId
const before = await request(route)

assert.equal(before.workspace.path, f.currentPath)
assert.equal(before.runtimeId, f.secondCodex)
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
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.sessionId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws.getByRole('button', { name: 'Diffs', exact: true }).click()
  await ws.getByLabel('Workspace repository', { exact: true }).waitFor()
  await ws.getByLabel('Diff source', { exact: true }).selectOption('run')
  await ws.getByLabel('Choose run', { exact: true }).selectOption(f.runId)
  await ws.getByText('Previous workspace · review only', { exact: true }).waitFor()
  assert.equal(await ws.getByRole('button', { name: 'Restore before run', exact: true }).count(), 0)
  await ws.getByRole('button', { name: /file.txt/ }).click()
  await page.getByText('+old computer edit', { exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-move-historical-diff.png') })
  await page
    .getByRole('dialog', { name: 'file.txt', exact: true })
    .getByRole('button', { name: 'Close modal', exact: true })
    .click()
  const runtime = page.getByRole('button', { name: /Runtime: Codex in Project Move E2E Two/ })

  await runtime.waitFor({ timeout: 35000 })
  await runtime.click()
  const computer = page.getByRole('menuitem', { name: /Project Move E2E One/ })

  await computer.waitFor()
  await computer.hover()
  const codex = page.getByRole('menuitem', { name: /^Codex(?:\s|$)/ }).last()

  await codex.waitFor()
  await codex.click()
  const dialog = page.getByRole('dialog', { name: /Move to/ })

  await dialog.waitFor({ timeout: 35000 })
  const submit = dialog.getByRole('button', { name: 'Move task', exact: true })

  assert.equal(await submit.isDisabled(), true, 'Must choose destination explicitly')
  await dialog.getByLabel('Destination project', { exact: true }).selectOption(f.firstProject)
  await dialog.getByLabel('Destination workspace', { exact: true }).selectOption('worktree')
  assert.equal(await submit.isDisabled(), false)
  await page.screenshot({ path: resolve(root, 'project-move-destination.png') })
  await submit.click()
  await dialog.waitFor({ state: 'hidden', timeout: 120000 })
  const moved = await request(route)

  assert.equal(moved.runtimeId, f.firstCodex)
  assert.equal(moved.workspace.projectId, f.firstProject)
  assert.notEqual(moved.workspace.path, f.oldPath)
  assert.notEqual(moved.workspace.path, f.currentPath)
  assert.equal(await readFile(resolve(f.oldPath, 'file.txt'), 'utf8'), 'old computer edit\n')
  assert.ok(await stat(f.currentPath))
  assert.ok(await stat(moved.workspace.path))
  await ws.getByRole('button', { name: 'Files', exact: true }).click()
  await ws.getByText('file.txt', { exact: true }).waitFor()
  assert.equal(await ws.getByText('apps', { exact: true }).count(), 0)
  await page.screenshot({ path: resolve(root, 'project-move-completed.png') })
  console.log(
    'Actual browser: historical diff review on old Computer, explicit destination Project/worktree selection, new checkout after move back, fresh workspace Files and preserved old folders.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-move-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-5500))
  throw error
} finally {
  await browser.close()
}
