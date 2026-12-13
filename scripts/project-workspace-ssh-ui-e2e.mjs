import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'ssh-project-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const remote = (await readFile(resolve(root, 'ssh-remote-fixture-path'), 'utf8')).trim()

assert.match(remote, /^\/home\/manik\/\.ngertiin-project-e2e\.[A-Za-z0-9]+$/)
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const request = async (path) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    headers: { Authorization: 'Bearer ' + token },
  })

  assert.equal(r.status, 200, path)

  return r.json()
}
const account = await request('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const route = '/agent/conversations/' + f.sessionId

assert.equal((await request(route)).workspace.path, f.linuxCwd)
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
const file = async (ws, path, text) => {
  await ws.getByRole('button', { name: 'Files', exact: true }).click()
  await ws.getByRole('button', { name: path, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: path, exact: true })

  await dialog.getByLabel('Workspace file content', { exact: true }).waitFor()
  assert.equal(
    await dialog.getByLabel('Workspace file content', { exact: true }).inputValue(),
    text,
  )

  return dialog
}
const close = async (dialog) =>
  dialog.getByRole('button', { name: 'Close modal', exact: true }).click()
const diff = async (ws, id) => {
  await ws.getByRole('button', { name: 'Diffs', exact: true }).click()
  await ws.getByLabel('Diff source', { exact: true }).selectOption('run')
  await ws.getByLabel('Choose run', { exact: true }).selectOption(id)
  await ws.getByText('Previous workspace · review only', { exact: true }).waitFor()
  assert.equal(await ws.getByRole('button', { name: 'Restore before run', exact: true }).count(), 0)
  await ws.getByRole('button', { name: /interactive.txt/ }).click()
  await page.getByText('+fixture interactive edit', { exact: true }).waitFor()

  return page.getByRole('dialog', { name: 'interactive.txt', exact: true })
}

try {
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.sessionId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })
  const remoteFile = await file(ws, 'base.txt', 'linux root\n')

  await page.screenshot({ path: resolve(root, 'project-ssh-linux-file.png') })
  await close(remoteFile)
  const oldMac = await diff(ws, f.macRunId)

  await page.screenshot({ path: resolve(root, 'project-ssh-mac-history.png') })
  await close(oldMac)
  const runtime = page.getByRole('button', { name: /Runtime: Claude Code in Project Linux E2E/ })

  await runtime.waitFor({ timeout: 35000 })
  await runtime.click()
  const mac = page.getByRole('menuitem', { name: /Project Native Protocol E2E/ })

  await mac.waitFor()
  await mac.hover()
  const claude = page.getByRole('menuitem', { name: /^Claude Code(?:\s|$)/ }).last()

  await claude.waitFor()
  await claude.click()
  const dialog = page.getByRole('dialog', { name: /Move to/ })

  await dialog.waitFor({ timeout: 35000 })
  const submit = dialog.getByRole('button', { name: 'Move task', exact: true })

  assert.equal(await submit.isDisabled(), true)
  await dialog.getByLabel('Destination project', { exact: true }).selectOption(f.macProject)
  await dialog.getByLabel('Destination workspace', { exact: true }).selectOption('worktree')
  await page.screenshot({ path: resolve(root, 'project-ssh-move-back.png') })
  await submit.click()
  await dialog.waitFor({ state: 'hidden', timeout: 120000 })
  const moved = await request(route)

  assert.equal(moved.runtimeId, f.macRuntime)
  assert.notEqual(moved.workspace.path, f.macCwd)
  assert.notEqual(moved.workspace.path, f.linuxCwd)
  assert.equal(moved.workspace.projectId, f.macProject)
  assert.ok(await stat(moved.workspace.path))
  const rootFile = await file(ws, 'base.txt', 'mac root\n')

  await close(rootFile)
  const linuxHistory = await diff(ws, f.linuxRunId)

  await page.screenshot({ path: resolve(root, 'project-ssh-linux-history.png') })
  await close(linuxHistory)
  assert.ok(f.linuxCwd.startsWith(remote + '/home/'))
  assert.equal(
    execFileSync(
      'ssh',
      ['-o', 'BatchMode=yes', 'manik', "cat -- '" + f.linuxCwd + "/interactive.txt'"],
      { encoding: 'utf8' },
    ),
    'fixture interactive edit\n',
  )
  assert.equal(
    await readFile(resolve(f.macCwd, 'interactive.txt'), 'utf8'),
    'fixture interactive edit\n',
  )
  console.log(
    'Actual Brave: Linux file opened from manik, Mac historical diff visible, explicit move back to a new Mac checkout, historical Linux diff still reviewable, both old checkouts preserved.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-ssh-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-5000))
  throw error
} finally {
  await browser.close()
}
