import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e'),
  f = JSON.parse(await readFile(resolve(root, 'project-terminal-ui-fixture.json'), 'utf8')),
  token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341',
  w = '/agent/conversations/' + f.sid + '/project-workspace'
const request = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return { status: r.status, data: await r.json() }
}
const ok = async (path, body, method) => {
  const r = await request(path, body, method)

  assert.equal(r.status, 200, path)

  return r.data
}
const account = await ok('/auth/me')

assert.equal((account.user ?? account).email, 'project-e2e@example.test')
const project = await ok('/agent/projects/' + f.projectId)
const action = {
  id: f.actionId,
  name: 'Terminal fixture action',
  command:
    "printf 'browser action bytes\\n' > action-ui.txt; printf 'ACTION_BROWSER_DONE\\n'; exit 0",
}

await ok(
  '/agent/projects/' + f.projectId,
  { expectedRevision: project.revision, settings: { ...project.settings, actions: [action] } },
  'PATCH',
)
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
const eventual = async (fn, done, ms = 15000) => {
  const end = Date.now() + ms
  let v

  do {
    v = await fn()
    if (done(v)) return v
    await new Promise((r) => setTimeout(r, 200))
  } while (Date.now() < end)
  throw new Error('Timed out: ' + JSON.stringify(v))
}
const content = (path) => readFile(resolve(f.cwd, path), 'utf8').catch(() => null)
const terminal = () => page.getByRole('dialog', { name: 'Workspace terminal', exact: true })
const ready = async () => {
  const d = terminal()

  await d.waitFor({ timeout: 35000 })
  await d.getByRole('status').getByText('Connected', { exact: true }).waitFor({ timeout: 35000 })

  return d
}
const type = async (d, command) => {
  await d.locator('.xterm-helper-textarea').focus()
  await page.keyboard.insertText(command)
  await page.keyboard.press('Enter')
}
const branchSwitch = () =>
  request(w + '/git', {
    operationId: randomUUID(),
    action: 'switch',
    branch: 'terminal-branch',
    expectedWorkspace: f.binding,
  })

try {
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.sid, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  })
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 45000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws.getByRole('button', { name: 'Terminal', exact: true }).click()
  let d = await ready()

  await type(d, "pwd -P; printf 'browser terminal bytes\\n' > browser-terminal.txt")
  await eventual(
    () => content('browser-terminal.txt'),
    (s) => s === 'browser terminal bytes\n',
  )
  assert.equal(await stat(resolve(f.projectPath, 'browser-terminal.txt')).catch(() => null), null)
  const blocked = await branchSwitch()

  assert.equal(blocked.status, 409)
  assert.equal(blocked.data.error.code, 'project_terminal_active')
  await page.screenshot({ path: resolve(root, 'project-terminal-actual.png') })
  await type(
    d,
    "printf 'started\\n' > terminal-close-started.txt; sleep 7; printf 'late\\n' > terminal-close-late.txt",
  )
  await eventual(
    () => content('terminal-close-started.txt'),
    (s) => s === 'started\n',
  )
  await d.getByRole('button', { name: 'Close modal', exact: true }).click()
  await d.waitFor({ state: 'hidden' })
  const after = await eventual(
    branchSwitch,
    (r) => r.data.error?.code !== 'project_terminal_active',
    15000,
  )

  assert.equal(after.status, 409)
  assert.equal(after.data.error.code, 'project_checkout_dirty')
  await new Promise((r) => setTimeout(r, 7500))
  assert.equal(await content('terminal-close-late.txt'), null)
  await ws.getByRole('button', { name: 'Actions', exact: true }).click()
  await ws.getByRole('button', { name: 'Run in terminal', exact: true }).click()
  d = await ready()
  await eventual(
    () => content('action-ui.txt'),
    (s) => s === 'browser action bytes\n',
  )
  await page.screenshot({ path: resolve(root, 'project-terminal-action-actual.png') })
  await type(d, 'exit')
  await d.getByText('Terminal exited', { exact: true }).first().waitFor({ timeout: 15000 })
  await d.getByRole('button', { name: 'Close modal', exact: true }).click()
  assert.equal(await stat(resolve(f.projectPath, 'action-ui.txt')).catch(() => null), null)
  console.log(
    'Actual Brave and Rust gateway: selected workspace terminal ran user input, branch guard held while open, close killed a running child with no late write and released confirmed guard, configured action ran in the exact checkout.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-terminal-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(-3500))
  throw error
} finally {
  await browser.close()
}
