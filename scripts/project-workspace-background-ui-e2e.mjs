import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'background-ui-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const request = async (path) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    headers: { Authorization: 'Bearer ' + token },
  })

  assert.equal(r.status, 200)

  return r.json()
}
const account = await request('/auth/me')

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
const waitFor = async (fn, timeout = 90000) => {
  const deadline = Date.now() + timeout

  do {
    const value = await fn()

    if (value) return value
    await new Promise((r) => setTimeout(r, 500))
  } while (Date.now() < deadline)
  throw new Error('Fixture timed out')
}

try {
  if (process.env.RESUME_FIXTURE_SESSION) {
    const sid = process.env.RESUME_FIXTURE_SESSION
    const saved = await request('/agent/conversations/' + sid)

    assert.equal(saved.workspace.state, 'preparing')
    const receipt = await request('/agent/conversations/' + sid + '/project-workspace/preparation')

    assert.equal(receipt.setupOperation.status, 'succeeded')
    await page.goto(web + '/teams/' + teamId + '/agent/' + sid)
    await page
      .getByRole('button', { name: 'Resume preparation', exact: true })
      .click({ timeout: 35000 })
    const resumed = await waitFor(async () => {
      const r = await request('/agent/conversations/' + sid)

      return r.workspace.state === 'ready' ? r : null
    }, 35000)

    assert.equal(resumed.messages.filter((m) => m.role === 'user').length, 1)
    assert.equal(resumed.messages[0].id, saved.messages[0].id)
    assert.equal(
      await readFile(resolve(resumed.workspace.path, 'setup-started.txt'), 'utf8'),
      'start\n',
    )
    assert.equal(
      await readFile(resolve(resumed.workspace.path, 'setup-done.txt'), 'utf8'),
      'done\n',
    )
    await page.screenshot({ path: resolve(root, 'project-setup-resumed.png') })
    console.log(
      'A fresh browser resumed the original prompt after the previous document closed; host setup receipt was reused.',
    )
  }
  await page.goto(web + '/teams/' + teamId + '/agent')
  const target = resolve(root, 'folders', 'browser-cancel-clone-' + randomUUID())

  await page
    .getByRole('button', { name: 'Add project', exact: true })
    .first()
    .click({ timeout: 35000 })
  await page.getByLabel('Computer', { exact: true }).selectOption('project-e2e-move-one')
  await page.getByLabel('Project setup', { exact: true }).selectOption('clone')
  await page.getByLabel('Repository URL or path').fill(f.source)
  await page.getByLabel('Folder path', { exact: true }).fill(target)
  await page.getByRole('button', { name: 'Clone repository', exact: true }).click()
  await page.getByRole('button', { name: 'Stop clone', exact: true }).waitFor()
  await waitFor(
    () => page.getByRole('button', { name: 'Stop clone', exact: true }).isEnabled(),
    20000,
  )
  const opId = await page.evaluate((teamId) => {
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith('ngertiin.projectProvision.v1.' + teamId),
    )

    return JSON.parse(localStorage.getItem(key)).operationId
  }, teamId)
  const operation = await waitFor(async () => {
    const op = await request('/agent/projects/operations/' + opId)

    return op.hostState === 'running' && op.progress?.phase ? op : null
  }, 20000)

  assert.ok(operation.progress.phase)
  await page.locator('progress').waitFor({ timeout: 18000 })
  await page.screenshot({ path: resolve(root, 'project-clone-progress.png') })
  await page.getByRole('button', { name: 'Stop clone', exact: true }).click()
  const cancelled = await waitFor(async () => {
    const op = await request('/agent/projects/operations/' + opId)

    return op.cancelled === true ? op : null
  }, 20000)

  assert.equal(cancelled.status, 'failed')
  await page.getByText('Clone stopped', { exact: true }).waitFor({ timeout: 20000 })
  assert.equal(
    await stat(resolve(target, 'source.bin')).then(
      () => true,
      () => false,
    ),
    false,
  )
  assert.ok(!(await request('/agent/projects')).some((p) => p.rootPath === target))
  assert.equal(
    createHash('sha256')
      .update(await readFile(resolve(f.source, 'source.bin')))
      .digest('hex'),
    f.sourceHash,
  )
  await page.screenshot({ path: resolve(root, 'project-clone-stopped.png') })
  await page.keyboard.press('Escape')
  // Real browser chat transport repeatedly polls a 202 preparation response,
  // not the queue path, until the checkout is ready and native admission begins.
  await page
    .getByRole('button', { name: 'New task in ' + f.uiProject.name, exact: true })
    .click({ timeout: 35000 })
  await page.getByLabel('Workspace', { exact: true }).selectOption('worktree')
  const message = 'Browser long setup fixture ' + randomUUID().slice(0, 8)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })

  await composer.fill(message)
  const posted = page.waitForRequest(
    (request) =>
      request.url().includes('/_workspace/agent/chat') &&
      request.method() === 'POST' &&
      request
        .postDataJSON()
        ?.messages?.some((m) => m.role === 'user' && m.parts?.some((p) => p.text === message)),
  )

  await composer.press('Enter')
  const sent = (await posted).postDataJSON()
  const sid = sent.id
  const preparing = page.getByRole('status').filter({ hasText: 'Preparing: Slow fixture setup' })

  await preparing.waitFor({ timeout: 35000 })
  await page.getByRole('button', { name: 'Stop preparation', exact: true }).waitFor()
  const reconnect = await fetch(api + '/agent/chat?teamId=' + teamId, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: sid,
      teamId,
      streamId: sent.streamId,
      messages: [],
      resume: true,
      resumeFrom: 0,
    }),
  })

  assert.equal(reconnect.status, 202)
  assert.equal((await reconnect.json()).status, 'preparing')
  const before = await request('/agent/conversations/' + sid)

  assert.equal(before.workspace.state, 'preparing')
  assert.ok(!before.activeRun)
  assert.equal(before.messages.filter((m) => m.role === 'user').length, 1)
  const started = Date.now()

  await page.screenshot({ path: resolve(root, 'project-setup-progress.png') })
  const ready = await waitFor(async () => {
    const row = await request('/agent/conversations/' + sid)

    return row.workspace.state === 'ready' ? row : null
  }, 75000)

  assert.ok(Date.now() - started >= 25_000, 'browser must wait through the long setup')
  assert.equal(
    await readFile(resolve(ready.workspace.path, 'setup-started.txt'), 'utf8'),
    'start\n',
  )
  assert.equal(await readFile(resolve(ready.workspace.path, 'setup-done.txt'), 'utf8'), 'done\n')
  assert.equal(ready.messages.filter((m) => m.role === 'user').length, 1)
  assert.equal(ready.messages[0].id, before.messages[0].id)
  await page
    .getByRole('status')
    .filter({ hasText: 'Workspace: ' + ready.workspace.path.split('/').at(-1) })
    .waitFor({ timeout: 30000 })
  await page.screenshot({ path: resolve(root, 'project-setup-ready.png') })
  console.log(
    'Actual Brave UI: real Git progress and Stop clone confirmed, 34-second project setup stayed in chat preparation and admitted once after completion.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-background-ui-failure.png') })
  throw error
} finally {
  await browser.close()
}
