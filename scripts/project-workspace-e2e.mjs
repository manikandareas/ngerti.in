import assert from 'node:assert/strict'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = resolve(process.env.PROJECT_E2E_DIR ?? '.dev/project-workspace-e2e')
const api = process.env.PROJECT_E2E_API ?? 'http://127.0.0.1:8342'
const web = process.env.PROJECT_E2E_WEB ?? 'http://127.0.0.1:8341'

assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/)
assert.match(web, /^http:\/\/127\.0\.0\.1:\d+$/)
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const request = async (path, method = 'GET', body) => {
  const response = await fetch(api + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  return { status: response.status, data: await response.json() }
}
const account = await request('/auth/me')

assert.equal(account.data.email ?? account.data.user?.email, 'project-e2e@example.test')

const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []

page.on('pageerror', (error) => errors.push(error.message))
await context.addCookies([
  {
    name: 'ngertiin_session',
    value: token,
    url: web + '/_workspace',
    httpOnly: true,
    sameSite: 'Strict',
  },
])
const folder = resolve(root, 'folders', `browser-${Date.now()}`)

await mkdir(folder, { recursive: true })
const basename = folder.split('/').at(-1)
const list = async () => {
  const response = await request('/agent/projects?teamId=' + teamId)

  assert.equal(response.status, 200)

  return response.data
}

try {
  await page.goto(web + '/teams/' + teamId + '/agent')
  await page
    .getByRole('button', { name: 'Add project', exact: true })
    .first()
    .waitFor({ timeout: 35_000 })
  await page.getByRole('button', { name: 'Add project', exact: true }).first().click()
  await page.getByLabel('Computer', { exact: true }).waitFor()
  await page.getByLabel('Computer', { exact: true }).selectOption('project-e2e-mac')
  await page.getByLabel('Folder path', { exact: true }).fill(folder)
  await page.getByRole('button', { name: 'Browse folders', exact: true }).click()
  await page.getByRole('button', { name: 'Use folder', exact: true }).click()
  await page.getByRole('button', { name: 'Add project', exact: true }).last().click()
  await page.getByText(basename, { exact: true }).first().waitFor()
  const created = (await list()).find(
    (p) => p.rootPath === folder || p.rootPath.endsWith('/' + basename),
  )

  assert.ok(created, 'UI must persist the Project to the real backend')
  const newTask = page.getByRole('button', { name: 'New task in ' + basename, exact: true })

  await newTask.waitFor()
  await newTask.locator('..').getByRole('button', { name: 'Project settings' }).click()
  const renamed = 'E2E renamed ' + Date.now()

  await page.getByLabel('Name', { exact: true }).fill(renamed)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText(renamed, { exact: true }).first().waitFor()
  const project = (await list()).find((p) => p.id === created.id)

  assert.equal(project.name, renamed)
  assert.equal(project.rootPath, created.rootPath)
  const renamedTask = page.getByRole('button', { name: 'New task in ' + renamed, exact: true })

  await renamedTask.click()
  await page.getByText('New task in ' + renamed, { exact: true }).waitFor()
  await renamedTask.locator('..').getByRole('button', { name: 'Project settings' }).click()
  await page.getByRole('button', { name: 'Archive project' }).click()
  await page.getByText(renamed, { exact: true }).first().waitFor({ state: 'hidden' })
  assert.ok((await list()).find((p) => p.id === project.id).archivedAt)
  await page.getByRole('button', { name: 'Add project', exact: true }).first().click()
  const archivedRow = page.getByText(renamed, { exact: true }).first().locator('..')

  await archivedRow.getByRole('button', { name: 'Restore', exact: true }).click()
  await page.getByRole('button', { name: 'New task in ' + renamed, exact: true }).waitFor()
  assert.equal((await list()).find((p) => p.id === project.id).archivedAt, null)
  await page.keyboard.press('Escape')
  const repairedPath = resolve(root, 'folders', 'repaired-' + Date.now())

  await mkdir(repairedPath)
  await page
    .getByRole('button', { name: 'New task in ' + renamed, exact: true })
    .locator('..')
    .getByRole('button', { name: 'Project settings' })
    .click()
  await page.getByRole('button', { name: 'Repair folder', exact: true }).click()
  await page.getByLabel('Folder path', { exact: true }).fill(repairedPath)
  await page.getByRole('button', { name: 'Verify and repair', exact: true }).click()
  await page.waitForFunction(
    async ({ teamId, id, suffix }) => {
      const response = await fetch('/_workspace/agent/projects?teamId=' + teamId, {
        headers: { 'x-ngertiin-client': 'workspace' },
      })

      return (
        response.ok && (await response.json()).find((p) => p.id === id)?.rootPath.endsWith(suffix)
      )
    },
    { teamId, id: project.id, suffix: repairedPath.split('/').at(-1) },
  )
  await page
    .getByRole('button', { name: 'Verify and repair', exact: true })
    .waitFor({ state: 'hidden' })
  await page
    .getByRole('button', { name: 'New task in ' + renamed, exact: true })
    .locator('..')
    .getByRole('button', { name: 'Project settings' })
    .click()
  await page.getByRole('button', { name: 'Remove project', exact: true }).click()
  await page
    .getByRole('button', { name: 'New task in ' + renamed, exact: true })
    .waitFor({ state: 'hidden' })
  assert.equal(
    (await list()).some((p) => p.id === project.id),
    false,
  )
  assert.ok((await stat(repairedPath)).isDirectory())
  await page.getByRole('button', { name: 'Add project', exact: true }).first().click()
  await page.getByLabel('Computer', { exact: true }).selectOption('project-e2e-mac')
  await page.getByLabel('Project setup', { exact: true }).selectOption('open')
  await page.getByLabel('Folder path', { exact: true }).fill(repairedPath)
  await page.getByRole('button', { name: 'Add project', exact: true }).last().click()
  await page.getByRole('button', { name: 'New task in ' + renamed, exact: true }).waitFor()
  assert.equal((await list()).find((p) => p.id === project.id).name, renamed)
  for (const mode of ['create', 'clone']) {
    const name = 'browser-' + mode + '-' + Date.now()
    const destination = resolve(root, 'folders', name)

    await page.getByRole('button', { name: 'Add project', exact: true }).first().click()
    await page.getByLabel('Computer', { exact: true }).selectOption('project-e2e-mac')
    await page.getByLabel('Project setup', { exact: true }).selectOption(mode)
    if (mode === 'clone')
      await page.getByLabel('Repository URL or path').fill(resolve(root, 'folders/demo'))
    else await page.getByLabel('Initialize Git repository').check()
    await page.getByLabel('Folder path', { exact: true }).fill(destination)
    await page
      .getByRole('button', {
        name: mode === 'clone' ? 'Clone repository' : 'Create project',
        exact: true,
      })
      .click()
    await page.getByRole('button', { name: 'New task in ' + name, exact: true }).waitFor()
    const created = (await list()).find((p) => p.rootPath.endsWith('/' + name))

    assert.equal(created.repositoryRoot, created.rootPath)
    assert.ok((await stat(resolve(destination, '.git'))).isDirectory())
    if (mode === 'clone') {
      await page.getByRole('button', { name: 'New task in ' + name, exact: true }).click()
      await page.getByLabel('Workspace', { exact: true }).selectOption('worktree')
      await page.getByLabel('Base reference', { exact: true }).selectOption('refs/heads/main')
      assert.equal(
        await page.getByLabel('Base reference', { exact: true }).inputValue(),
        'refs/heads/main',
      )
      await page.screenshot({ path: resolve(root, 'project-worktree-draft.png') })
    }
  }
  // A second browser document gets the persisted Project, not a local folder cache.
  const fresh = await context.newPage()

  await fresh.goto(web + '/teams/' + teamId + '/agent')
  await fresh.getByText(renamed, { exact: true }).first().waitFor()
  await fresh.close()
  const failedFixture = await readFile(
    resolve(root, 'failed-preparation-fixture.json'),
    'utf8',
  ).then(JSON.parse, () => null)

  if (failedFixture) {
    const failed = await request(
      '/agent/conversations/' + failedFixture.sessionId + '?teamId=' + teamId,
    )

    if (failed.data.workspace.state === 'failed') {
      await page.goto(web + '/teams/' + teamId + '/agent/' + failedFixture.sessionId)
      await page.getByText('Workspace preparation failed', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Retry preparation', exact: true }).click()
      await page.waitForFunction(
        async ({ url, teamId, sessionId }) => {
          const response = await fetch(
            url + '/_workspace/agent/conversations/' + sessionId + '?teamId=' + teamId,
            { headers: { 'x-ngertiin-client': 'workspace' } },
          )

          if (!response.ok) return false

          return (await response.json()).workspace?.state === 'ready'
        },
        { url: web, teamId, sessionId: failedFixture.sessionId },
        { timeout: 45_000 },
      )
      const ready = await request(
        '/agent/conversations/' + failedFixture.sessionId + '?teamId=' + teamId,
      )

      assert.equal(ready.data.messages.filter((message) => message.role === 'user').length, 1)
      assert.equal(
        ready.data.messages.find((message) => message.role === 'user').id,
        failedFixture.messageId,
      )
      await page.getByText(/^Workspace: /).waitFor({ timeout: 25_000 })
      await page.screenshot({ path: resolve(root, 'project-worktree-recovered.png') })
      if (failedFixture.projectName) {
        await page
          .getByRole('button', { name: 'New task in ' + failedFixture.projectName, exact: true })
          .locator('..')
          .getByRole('button', { name: 'Project settings' })
          .click()
        await page.getByRole('button', { name: 'Find project tasks', exact: true }).click()
        await page.getByLabel('Search project tasks', { exact: true }).fill('Workspace preparation')
        await page.getByLabel('Search project tasks', { exact: true }).press('Enter')
        await page
          .getByRole('button', { name: 'Workspace preparation fixture only', exact: true })
          .first()
          .waitFor()
        await page.screenshot({ path: resolve(root, 'project-task-search.png') })
      }
    }
  }
  if (failedFixture?.workspaceSessionId) {
    const workspaceSessionId = failedFixture.workspaceSessionId

    await page.goto(web + '/teams/' + teamId + '/agent/' + workspaceSessionId)
    const toggle = page.getByRole('button', { name: 'Toggle task summary', exact: true })

    await toggle.waitFor()
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
    const workspace = page.getByRole('region', { name: 'Workspace', exact: true })

    await workspace.waitFor()
    await workspace.getByRole('button', { name: 'first.txt', exact: true }).click()
    const editor = page.getByLabel('Workspace file content', { exact: true })

    await editor.waitFor()
    assert.equal(await editor.inputValue(), 'first workspace\n')
    await editor.fill('first workspace\nbrowser workspace edit\n')
    await page.getByRole('button', { name: 'Save file', exact: true }).click()
    await page.getByText('File saved', { exact: true }).waitFor()
    assert.equal(
      await readFile(resolve(failedFixture.workspacePath, 'first.txt'), 'utf8'),
      'first workspace\nbrowser workspace edit\n',
    )
    await page.screenshot({ path: resolve(root, 'project-file-editor.png') })
    await page.getByRole('button', { name: 'Reference in chat', exact: true }).click()
    await editor.waitFor({ state: 'hidden' })
    await workspace.getByRole('button', { name: 'Diffs', exact: true }).click()
    await workspace.getByRole('button', { name: /first.txt/ }).click()
    await page.getByText('+browser workspace edit', { exact: true }).waitFor()
    await page.screenshot({ path: resolve(root, 'project-diff-ui.png') })
    await page.keyboard.press('Escape')
    await workspace.getByRole('button', { name: 'Git', exact: true }).click()
    const fileRow = workspace.getByText('first.txt', { exact: true }).locator('..')

    await fileRow.getByRole('button', { name: 'Stage', exact: true }).click()
    await fileRow.getByRole('button', { name: 'Unstage', exact: true }).waitFor()
    const gitStatus = await request(
      '/agent/conversations/' + workspaceSessionId + '/project-workspace/git?teamId=' + teamId,
    )

    assert.equal(gitStatus.data.files.find((file) => file.path === 'first.txt').index, 'M')
    await page.screenshot({ path: resolve(root, 'project-git-ui.png') })
    await fileRow.getByRole('button', { name: 'Unstage', exact: true }).click()
  }
  await page.screenshot({ path: resolve(root, 'project-registry-browser.png') })
  assert.equal(errors.length, 0, errors.join('\n'))
  console.log(
    'Real browser + API + MongoDB + device tunnel: folder browse/open, Git folder creation, repository clone, rename, scoped Task draft, archive/restore and cross-document persistence passed.',
  )
} catch (error) {
  await page.screenshot({ path: resolve(root, 'project-registry-browser-failure.png') })
  console.error('Browser body:', (await page.locator('body').innerText()).slice(0, 4000))
  throw error
} finally {
  await browser.close()
}
