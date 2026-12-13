import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const f = JSON.parse(await readFile(resolve(root, 'delegation-ui-fixture.json'), 'utf8'))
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
const project = await request('/agent/projects/' + f.projectId)
const assigned = await request('/agent/conversations/' + f.assignmentTaskId)
const specialist = await request('/agent/conversations/' + f.workerId)

assert.equal(assigned.parentSessionId, f.workerId)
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
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.assignmentTaskId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })
  const parent = ws.getByRole('button', { name: 'Open parent conversation', exact: true })

  await parent.waitFor({ timeout: 35000 })
  const sidebarRow = page.getByRole('button', { name: project.name, exact: true })

  await sidebarRow.waitFor()
  const task = page.getByText(assigned.title, { exact: true })

  // One sidebar row plus the open conversation header, never another Bot tree copy.
  if ((await task.count()) < 2) await sidebarRow.click()
  await task.nth(1).waitFor()
  assert.equal(await task.count(), 2)
  await ws.getByText('file.txt', { exact: true }).waitFor({ timeout: 35000 })
  await page.screenshot({ path: resolve(root, 'project-assignment-bot.png') })
  await parent.click()
  await page.getByText(specialist.title, { exact: true }).nth(1).waitFor({ timeout: 20000 })
  await ws
    .getByRole('button', { name: 'Open parent conversation', exact: true })
    .waitFor({ state: 'hidden' })
  await page.goto(web + '/teams/' + teamId + '/agent/' + f.isolatedId)
  await toggle.waitFor({ timeout: 35000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  await ws.getByRole('button', { name: 'Open parent conversation', exact: true }).waitFor()
  await ws.getByText('child.txt', { exact: true }).waitFor({ timeout: 35000 })
  await page.screenshot({ path: resolve(root, 'project-delegated-task.png') })
  console.log(
    'Actual browser: assignment retains specialist parent link and appears once in Project; isolated child retains its source parent link.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-delegation-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(0, 4000))
  throw error
} finally {
  await browser.close()
}
