import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'sync-ui-fixture.json'), 'utf8'))
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const tokens = await Promise.all(
  ['token', 'sync-owner-token', 'sync-member-token'].map((x) =>
    readFile(resolve(root, x), 'utf8').then((v) => v.trim()),
  ),
)

assert.notEqual(tokens[0], tokens[1])
const api = 'http://127.0.0.1:8342',
  web = 'http://127.0.0.1:8341'
const request = async (
  path,
  body,
  method = body === undefined ? 'GET' : 'PATCH',
  token = tokens[0],
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  assert.equal(r.status, 200, path)

  return r.json()
}
const profile = await request('/auth/me'),
  other = await request('/auth/me', undefined, 'GET', tokens[1])

assert.equal((profile.user ?? profile).email, 'project-e2e@example.test')
assert.equal((profile.user ?? profile).id, (other.user ?? other).id)
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = async (token) => {
  const c = await browser.newContext({ viewport: { width: 1600, height: 1000 } })

  await c.addCookies([
    {
      name: 'ngertiin_session',
      value: token,
      url: web + '/_workspace',
      httpOnly: true,
      sameSite: 'Strict',
    },
  ])

  return c
}
const [first, second, member] = await Promise.all(tokens.map(context))
const [a, b, m] = await Promise.all([first.newPage(), second.newPage(), member.newPage()])
const route = web + '/teams/' + teamId + '/agent/' + f.sessionId
const projectPath = '/agent/projects/' + f.projectId
const projectRow = (p) => p.locator(`[data-task-reflow-key="project:${f.projectId}"]`)
const taskRow = (p) => p.locator(`[data-task-reflow-key="agent-session:${f.sessionId}"]`)
const newTask = (p, name) => p.getByRole('button', { name: 'New task in ' + name, exact: true })
const current = () => request(projectPath)
const inProject = async (p, should) =>
  p.waitForFunction(
    ({ pid, sid, should }) => {
      const project = globalThis.document.querySelector(`[data-task-reflow-key="project:${pid}"]`),
        task = globalThis.document.querySelector(`[data-task-reflow-key="agent-session:${sid}"]`)

      return !!project && !!task && (project.parentElement === task.parentElement) === should
    },
    { pid: f.projectId, sid: f.sessionId, should },
    { timeout: 20000 },
  )
const rename = async (p, from, to) => {
  await newTask(p, from).locator('..').getByRole('button', { name: 'Project settings' }).click()
  await p.getByLabel('Name', { exact: true }).fill(to)
  const receipt = p.waitForResponse(
    (r) =>
      r.url().includes('/agent/projects/' + f.projectId) &&
      r.request().method() === 'PATCH' &&
      r.status() === 200,
  )

  await p.getByRole('button', { name: 'Save', exact: true }).click()
  await receipt
  await newTask(p, to).waitFor()
}

try {
  if (process.argv.includes('--tail')) {
    const archived = await current()

    assert.ok(archived.archivedAt)
    const detached = await request('/agent/conversations/' + f.sessionId)

    assert.equal(detached.workspace.projectId, undefined)
    assert.equal(detached.workspace.path, f.folder)
    await a.goto(route, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await b.goto(route, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await Promise.all([
      taskRow(a).waitFor({ timeout: 60000 }),
      taskRow(b).waitFor({ timeout: 60000 }),
    ])
    assert.equal(await projectRow(a).count(), 0)
    assert.equal(await projectRow(b).count(), 0)
    await b.screenshot({ path: resolve(root, 'project-sync-archived.png') })
    await request(projectPath, { expectedRevision: archived.revision, archived: false })
    await Promise.all([
      newTask(a, archived.name).waitFor({ timeout: 20000 }),
      newTask(b, archived.name).waitFor({ timeout: 20000 }),
    ])
    await request('/agent/conversations/' + f.sessionId + '/project-organization', {
      projectId: f.projectId,
    })
    await b.waitForFunction(
      ({ pid, sid }) => {
        const p = globalThis.document.querySelector(`[data-task-reflow-key="project:${pid}"]`),
          t = globalThis.document.querySelector(`[data-task-reflow-key="agent-session:${sid}"]`)

        return !!p && (!t || p.parentElement === t.parentElement)
      },
      { pid: f.projectId, sid: f.sessionId },
      { timeout: 20000 },
    )
    if (!(await taskRow(b).count()))
      await projectRow(b).getByText(archived.name, { exact: true }).click()
    await inProject(b, true)
    assert.equal(await taskRow(b).count(), 1)
    const final = await request('/agent/conversations/' + f.sessionId)

    assert.equal(final.workspace.projectId, f.projectId)
    assert.equal(final.workspace.path, f.folder)
    await b.screenshot({ path: resolve(root, 'project-sync-reattached.png') })
    console.log(
      'Actual two independent browser sessions verified persisted archived state, restore propagated, reattached Task grouped exactly once without changing its folder.',
    )
  } else {
    const connections = []

    b.on('response', (r) => {
      if (r.url().includes('/agent-changes') && r.status() === 200) connections.push(Date.now())
    })
    await a.goto(route, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await b.goto(route, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await m.goto(web + '/teams/' + teamId + '/agent', {
      waitUntil: 'domcontentloaded',
      timeout: 90000,
    })
    const name = (await current()).name

    await Promise.all([
      newTask(a, name).waitFor({ timeout: 200000 }),
      newTask(b, name).waitFor({ timeout: 200000 }),
    ])
    await m
      .getByRole('button', { name: 'Add project', exact: true })
      .first()
      .waitFor({ timeout: 200000 })
    assert.equal(await projectRow(m).count(), 0)
    for (const p of [a, b]) {
      if (!(await taskRow(p).count())) await projectRow(p).getByText(name, { exact: true }).click()
      await taskRow(p).waitFor()
    }
    await inProject(a, true)
    await inProject(b, true)
    await b.waitForFunction(() => globalThis.document.querySelector('[data-sidebar-row]') !== null)
    await new Promise((r) => setTimeout(r, 700))
    assert.ok(connections.length > 0, 'second browser follows the scoped push stream')
    const renamed = 'Sync live ' + randomUUID().slice(0, 8)

    await rename(a, name, renamed)
    await newTask(b, renamed).waitFor({ timeout: 3000 })
    assert.equal(await newTask(b, name).count(), 0)
    assert.equal(await projectRow(m).count(), 0)
    await b.screenshot({ path: resolve(root, 'project-sync-live.png') })
    console.log(
      'Two independently verified browser sessions: Project rename propagated in under the project polling interval.',
    )
    await second.setOffline(true)
    const offlineName = 'Sync recovered ' + randomUUID().slice(0, 8)

    await rename(a, renamed, offlineName)
    assert.equal(await newTask(b, renamed).count(), 1)
    const n = connections.length

    // Chromium's offline emulation blocks new requests but can retain an existing
    // SSE response. The isolated backend restart guarantees the live stream drops.
    if (process.env.PROJECT_SYNC_RESTART_GATE) {
      console.log('OFFLINE_READY: restart isolated fixture backend now')
      const deadline = Date.now() + 90000

      while (
        !(await stat(process.env.PROJECT_SYNC_RESTART_GATE).then(
          () => true,
          () => false,
        ))
      ) {
        if (Date.now() > deadline) throw new Error('fixture restart gate not released')
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    await second.setOffline(false)
    await newTask(b, offlineName).waitFor({ timeout: 25000 })
    const deadline = Date.now() + 25000

    while (connections.length <= n && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 250))
    assert.ok(connections.length > n, 'second browser reconnected its actual event stream')
    await b.screenshot({ path: resolve(root, 'project-sync-reconnected.png') })
    // A right-click task organization operation changes the other browser's grouping.
    await taskRow(a).click({ button: 'right' })
    await a.getByText('Remove from project', { exact: true }).click()
    await inProject(a, false)
    await inProject(b, false)
    const detail = await request('/agent/conversations/' + f.sessionId)

    assert.equal(detail.workspace.projectId, undefined)
    assert.equal(detail.workspace.path, f.folder)
    await b.screenshot({ path: resolve(root, 'project-sync-detached.png') })
    await newTask(a, offlineName)
      .locator('..')
      .getByRole('button', { name: 'Project settings' })
      .click()
    await a.getByRole('button', { name: 'Archive project', exact: true }).click()
    await projectRow(b).waitFor({ state: 'hidden', timeout: 20000 })
    const archived = await current()

    assert.ok(archived.archivedAt)
    await request(projectPath, { expectedRevision: archived.revision, archived: false })
    await newTask(b, offlineName).waitFor({ timeout: 20000 })
    await request('/agent/conversations/' + f.sessionId + '/project-organization', {
      projectId: f.projectId,
    })
    await b.waitForFunction(
      ({ pid, sid }) => {
        const project = globalThis.document.querySelector(`[data-task-reflow-key="project:${pid}"]`),
          task = globalThis.document.querySelector(`[data-task-reflow-key="agent-session:${sid}"]`)

        return !!project && (!task || project.parentElement === task.parentElement)
      },
      { pid: f.projectId, sid: f.sessionId },
      { timeout: 20000 },
    )
    if (!(await taskRow(b).count()))
      await projectRow(b).getByText(offlineName, { exact: true }).click()
    await inProject(b, true)
    assert.equal(
      (await request('/agent/conversations/' + f.sessionId)).workspace.projectId,
      f.projectId,
    )
    assert.equal(await taskRow(b).count(), 1)
    await b.screenshot({ path: resolve(root, 'project-sync-reattached.png') })
    console.log(
      'Actual offline/reconnect and task organization: registry caught up, detached task moved to Tasks, archive/restore propagated, reattach restored one Project row without duplicate or folder relocation.',
    )
  }
} catch (error) {
  await a.screenshot({ path: resolve(root, 'project-sync-a-failure.png') })
  await b.screenshot({ path: resolve(root, 'project-sync-b-failure.png') })
  console.error((await b.locator('body').innerText()).slice(0, 4000))
  throw error
} finally {
  await browser.close()
}
