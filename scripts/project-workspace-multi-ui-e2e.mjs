import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('.dev/project-workspace-e2e')
const fixture = JSON.parse(await readFile(resolve(root, 'multi-ui-fixture.json'), 'utf8'))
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
const projectRoute = '/agent/projects/' + fixture.projectId
const git = (path, ...args) =>
  execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trimEnd()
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
const route = web + '/teams/' + teamId + '/agent'

try {
  await page.goto(route)
  const newTask = page.getByRole('button', {
    name: 'New task in ' + fixture.projectName,
    exact: true,
  })

  await newTask.waitFor({ timeout: 35000 })
  const settings = newTask
    .locator('..')
    .getByRole('button', { name: 'Project settings', exact: true })
  const saveFolders = async (wanted) => {
    await settings.click()
    await page.getByRole('button', { name: 'Discover repositories', exact: true }).click()
    const input = page.getByLabel('Repository folders', { exact: true })

    await input.waitFor()
    const B = page.getByLabel(fixture.repositoryB, { exact: true })

    await B.waitFor()
    if ((await B.isChecked()) !== wanted) await B.setChecked(wanted)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await input.waitFor({ state: 'hidden' })
    const actual = await request(projectRoute)

    assert.equal(actual.settings.repositoryFolders.includes(fixture.repositoryB), wanted)
  }

  await saveFolders(false)
  await saveFolders(true)
  await newTask.click()
  await page.getByText('New task in ' + fixture.projectName, { exact: true }).waitFor()
  await page.getByLabel('Workspace', { exact: true }).selectOption('worktree')
  await page
    .getByLabel('Base reference · ' + fixture.repositoryA, { exact: true })
    .selectOption('refs/heads/frontend-base')
  await page
    .getByLabel('Base reference · ' + fixture.repositoryB, { exact: true })
    .selectOption('refs/heads/backend-base')
  await page.waitForFunction((label) => {
    const select = [...globalThis.document.querySelectorAll('select[aria-label]')].find(
      (el) => el.getAttribute('aria-label') === label,
    )

    if (!select) return false
    for (let element = select; element; element = element.parentElement) {
      const css = globalThis.getComputedStyle(element)

      if (Number(css.opacity) < 0.98 || css.visibility === 'hidden') return false
    }

    return true
  }, 'Base reference · ' + fixture.repositoryB)
  await page.screenshot({ path: resolve(root, 'project-multi-draft.png'), animations: 'disabled' })
  await page.goto(route + '/' + fixture.sessionId)
  const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

  await toggle.waitFor()
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  const ws = page.getByRole('region', { name: 'Workspace', exact: true })

  await ws
    .getByText('Isolated repository layout; other project folders are excluded.', { exact: true })
    .waitFor()
  await ws.getByRole('button', { name: 'Git', exact: true }).click()
  const repo = ws.getByLabel('Workspace repository', { exact: true })

  await repo.selectOption(fixture.repositoryA)
  const rowA = ws.getByText('run-a.txt', { exact: true }).locator('..')

  await rowA.getByRole('button', { name: 'Stage', exact: true }).click()
  await rowA.getByRole('button', { name: 'Unstage', exact: true }).waitFor()
  assert.equal(
    git(resolve(fixture.path, fixture.repositoryA), 'status', '--porcelain'),
    'A  run-a.txt',
  )
  assert.equal(
    git(resolve(fixture.path, fixture.repositoryB), 'status', '--porcelain'),
    '?? run-b.txt',
  )
  await rowA.getByRole('button', { name: 'Unstage', exact: true }).click()
  await rowA.getByRole('button', { name: 'Stage', exact: true }).waitFor()
  await repo.selectOption(fixture.repositoryB)
  await ws.getByText('run-b.txt', { exact: true }).waitFor()
  assert.equal(await ws.getByText('run-a.txt', { exact: true }).count(), 0)
  await page.screenshot({ path: resolve(root, 'project-multi-git.png') })
  await ws.getByRole('button', { name: 'Diffs', exact: true }).click()
  await ws.getByLabel('Diff source', { exact: true }).selectOption('run')
  await ws.getByLabel('Choose run', { exact: true }).selectOption(fixture.runId)
  await ws.getByRole('button', { name: /run-b.txt/ }).click()
  await page.getByText('+after-b', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  const recoveries = ws.getByRole('button', { name: /Recovery checkpoint/ })
  const priorRecoveryCount = await recoveries.count()

  await ws.getByRole('button', { name: 'Restore before run', exact: true }).click()
  await page.getByRole('button', { name: 'Preview restore', exact: true }).click()
  await page.getByRole('button', { name: 'Restore files', exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-multi-restore.png') })
  await page.getByRole('button', { name: 'Restore files', exact: true }).click()
  await page.locator('[role=dialog][aria-modal=true]').waitFor({ state: 'hidden' })
  assert.equal(
    await readFile(resolve(fixture.path, fixture.repositoryB, 'run-b.txt'), 'utf8'),
    'before-b\n',
  )
  assert.equal(
    await readFile(resolve(fixture.path, fixture.repositoryA, 'run-a.txt'), 'utf8'),
    'after-a\n',
  )
  await recoveries.nth(priorRecoveryCount).waitFor()
  await recoveries.first().click()
  await page.getByRole('button', { name: 'Preview restore', exact: true }).click()
  await page.getByRole('button', { name: 'Restore files', exact: true }).click()
  await page.locator('[role=dialog][aria-modal=true]').waitFor({ state: 'hidden' })
  assert.equal(
    await readFile(resolve(fixture.path, fixture.repositoryB, 'run-b.txt'), 'utf8'),
    'after-b\n',
  )
  await ws.getByRole('button', { name: 'Actions', exact: true }).click()
  await repo.selectOption(fixture.repositoryB)
  await ws.getByRole('button', { name: 'Run action', exact: true }).click()
  await ws.getByText(/Action completed/).waitFor()
  await ws.getByText(resolve(fixture.path, fixture.repositoryB), { exact: true }).waitFor()
  await page.screenshot({ path: resolve(root, 'project-multi-actions.png') })
  console.log(
    'Browser repository discovery/config, per-repo bases, selected Git staging/diff/restore and selected action cwd passed against real host.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-multi-ui-failure.png') })
  console.error((await page.locator('body').innerText()).slice(0, 4500))
  throw error
} finally {
  await browser.close()
}
