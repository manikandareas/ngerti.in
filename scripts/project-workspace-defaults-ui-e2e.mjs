import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const request = async (path, body, method = body ? 'POST' : 'GET', expected = 200) => {
  const response = await fetch(api + path + '?teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const result = await response.json()

  assert.equal(response.status, expected, path + ': ' + JSON.stringify(result))

  return result
}
const account = await request('/auth/me')
const owner = account.user ?? account

assert.equal(owner.email, 'project-e2e@example.test')
const codex = `local_${owner.id}_project-e2e-move-one_codex`
const claude = `local_${owner.id}_project-e2e-move-one`
const wrongAgent = `local_${owner.id}_project-e2e-move-two_codex`
const folder = resolve(root, 'folders', 'defaults-' + randomUUID())
const name = 'Defaults E2E ' + randomUUID().slice(0, 8)

await mkdir(folder, { recursive: true })
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

git(folder, 'init', '-q', '-b', 'main')
git(folder, 'config', 'user.name', 'Project E2E')
git(folder, 'config', 'user.email', 'project-e2e@example.test')
await writeFile(resolve(folder, 'file.txt'), 'source\n')
git(folder, 'add', '-A')
git(folder, 'commit', '-qm', 'root')
const project = await request(
  '/agent/projects',
  {
    deviceId: 'project-e2e-move-one',
    rootPath: folder,
    name,
  },
  'POST',
  201,
)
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
const projectTask = page.getByRole('button', { name: 'New task in ' + name, exact: true })
const runtime = (provider) =>
  page.getByRole('button', {
    name: new RegExp('Runtime: ' + provider + ' in Project Move E2E One'),
  })

async function send(provider, expectedRuntime, expectedModel) {
  await runtime(provider).waitFor({ timeout: 35000 })
  const workspace = page.getByLabel('Workspace', { exact: true })

  assert.equal(await workspace.inputValue(), 'worktree')
  const message = 'Offline defaults fixture ' + randomUUID()
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })

  await composer.fill(message)
  const posted = page.waitForRequest(
    (r) =>
      r.url().includes('/_workspace/agent/chat') &&
      r.method() === 'POST' &&
      r
        .postDataJSON()
        ?.messages?.some((m) => m.role === 'user' && m.parts?.some((p) => p.text === message)),
    { timeout: 45000 },
  )

  await composer.press('Enter')
  const body = (await posted).postDataJSON()

  assert.equal(body.runtimeId, expectedRuntime)
  if (expectedModel) assert.equal(body.initialSessionConfig?.model, expectedModel)
  let task

  for (let i = 0; i < 60; i++) {
    const response = await fetch(api + '/agent/conversations/' + body.id + '?teamId=' + teamId, {
      headers: { Authorization: 'Bearer ' + token },
    })

    if (response.ok) task = await response.json()
    if (task?.workspace?.state === 'ready') break
    await new Promise((r) => setTimeout(r, 500))
  }
  assert.equal(task?.workspace?.state, 'ready')
  assert.equal(task.workspace.projectId, project.id)
  assert.equal(task.runtimeId, expectedRuntime)
  assert.notEqual(task.workspace.path, folder)
  assert.match(git(task.workspace.path, 'branch', '--show-current'), /^fixture-default\//)
  assert.equal(git(folder, 'branch', '--show-current'), 'main')
  assert.equal(git(folder, 'status', '--porcelain'), '')
}
try {
  await page.goto(web + '/teams/' + teamId + '/agent', { waitUntil: 'domcontentloaded' })
  await projectTask.waitFor({ timeout: 45000 })
  await projectTask.locator('..').getByRole('button', { name: 'Project settings' }).click()
  await page.getByLabel('Icon', { exact: true }).fill('📚')
  await page.getByLabel('Default agent').selectOption(codex)
  await page.getByLabel('Default model').selectOption('fixture-model')
  await page.getByLabel('Default workspace').selectOption('worktree')
  await page.getByLabel('Worktree branch prefix', { exact: true }).fill('fixture-default/')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByLabel('Default agent').waitFor({ state: 'hidden' })
  const current = (await request('/agent/projects')).find((p) => p.id === project.id)

  assert.equal(current.icon, '📚')
  assert.equal(current.settings.defaultRuntimeId, codex)
  assert.equal(current.settings.defaultModel, 'fixture-model')
  assert.equal(current.settings.workspaceMode, 'worktree')
  assert.equal(current.settings.branchPrefix, 'fixture-default/')
  await request(
    '/agent/projects/' + project.id,
    {
      expectedRevision: current.revision,
      settings: { defaultRuntimeId: wrongAgent },
    },
    'PATCH',
    409,
  )
  // Old client preference refers to another Computer. The Project default must
  // win instead of falling through to an arbitrary eligible local runtime.
  await page.evaluate(
    ({ key, wrongAgent }) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          runtimeId: wrongAgent,
          pick: { model: 'unrelated-model' },
        }),
      ),
    { key: `ngertiin.agent.runtimeInstance.${teamId}:project:${project.id}`, wrongAgent },
  )
  await projectTask.click()
  await runtime('Codex').waitFor({ timeout: 35000 })
  await page
    .getByRole('button', { name: /Model settings: Fixture model/i })
    .waitFor({ timeout: 35000 })
  await page.screenshot({ path: resolve(root, 'project-defaults-codex.png') })
  await send('Codex', codex, 'fixture-model')
  await projectTask.click()
  await runtime('Codex').waitFor({ timeout: 35000 })
  await runtime('Codex').click()
  const computer = page.getByRole('menuitem', { name: /Project Move E2E One/ })

  await computer.waitFor()
  await computer.hover()
  await page
    .getByRole('menuitem', { name: /^Claude Code(?:\s|$)/ })
    .last()
    .click()
  await runtime('Claude Code').waitFor()
  await page.screenshot({ path: resolve(root, 'project-defaults-explicit-claude.png') })
  await send('Claude Code', claude)
  await projectTask.click()
  await runtime('Claude Code').waitFor({ timeout: 35000 })
  console.log(
    'Actual browser: Project defaults and stale wrong-Computer preference, model choice in initial request, actual default Git branch/worktree, explicit eligible Claude override and retained choice; offline fixture only.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-defaults-failed.png') })
  console.error((await page.locator('body').innerText()).slice(-4000))
  throw error
} finally {
  await browser.close()
}
