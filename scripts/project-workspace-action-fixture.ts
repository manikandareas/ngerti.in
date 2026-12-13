import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export async function prepareActionProject() {
  assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
  assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
  const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()

  const { request, ok } = fixtureApi(token, teamId)
  const me = await ok('/auth/me')
  const user = me.user ?? me

  assert.equal(user.email, 'project-e2e@example.test')
  const deviceId = 'project-e2e-mac'
  const computer = { ownerId: user.id, deviceId }
  const runtimeId = 'local_' + user.id + '_' + deviceId + '_codex'
  const git = (path: string, ...args: string[]) =>
    execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trimEnd()
  const conversation = (id: string) => '/agent/conversations/' + id
  const workspace = (id: string) => conversation(id) + '/project-workspace'
  const project = await ok(
    '/agent/projects/provision',
    {
      deviceId,
      rootPath: resolve(root, 'folders', 'advanced-' + randomUUID()),
      mode: 'clone',
      source: resolve(root, 'folders/demo'),
      operationId: randomUUID(),
    },
    'POST',
    201,
  )
  const projectRoute = '/agent/projects/' + project.id
  let revision = project.revision
  const settings = async (
    actions: {
      id: string
      name: string
      command: string
      runOnSetup?: boolean
      runOnSettle?: boolean
    }[],
  ) => {
    const result = await ok(
      projectRoute,
      { expectedRevision: revision, settings: { actions } },
      'PATCH',
    )

    revision = result.revision
  }
  const body = (
    selection: { mode: 'worktree' } | { mode: 'root' } | { mode: 'existing'; path: string } = {
      mode: 'worktree',
    },
  ) => ({
    id: randomUUID(),
    streamId: randomUUID(),
    teamId,
    runtimeId,
    workspace: { kind: 'folder', path: project.rootPath, projectId: project.id, selection },
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'Advanced project preparation fixture only' }],
      },
    ],
  })

  async function getTask(id: string) {
    return ok(conversation(id))
  }
  async function chatResult(input: unknown) {
    const deadline = Date.now() + 90_000

    do {
      const result = await request('/agent/chat', input)

      if (result.status !== 202 || result.data?.status !== 'preparing') return result
      await sleep(300)
    } while (Date.now() < deadline)
    throw new Error('Workspace preparation did not finish')
  }
  const launch = async (
    input:
      | ReturnType<typeof body>
      | (Omit<ReturnType<typeof body>, 'workspace'> & {
          workspace: { kind: string; path: string; scratch: true }
        }),
  ) => {
    const result = await chatResult(input)

    assert.equal(result.status, 200, JSON.stringify(result.data))
    const task = await getTask(input.id)

    assert.equal(task.workspace.state, 'ready')
    assert.equal(
      task.messages.filter((message: { role: string }) => message.role === 'user').length,
      1,
    )

    return task.workspace
  }
  const setup = {
    id: 'setup',
    name: 'Initialize fixture',
    command: "printf 'setup\\n' >> setup-count.txt",
    runOnSetup: true,
  }
  const manual = {
    id: 'manual',
    name: 'Print checkout',
    command: "pwd -P; printf 'manual\\n' >> manual-count.txt",
  }
  const settle = {
    id: 'settle',
    name: 'Settle fixture',
    command: "printf 'settle\\n' >> settled-count.txt",
    runOnSettle: true,
  }

  await mkdir(resolve(project.rootPath, '.ngertiin'), { recursive: true })
  const configPath = resolve(project.rootPath, '.ngertiin/project.json')

  await writeFile(configPath, JSON.stringify({ version: 1, actions: [setup, manual, settle] }))
  const config = await ok(projectRoute + '/config')

  assert.equal(config.settings.actions.length, 3)
  assert.equal((await ok(projectRoute)).settings.actions, undefined)
  await writeFile(
    configPath,
    JSON.stringify({ version: 1, actions: [setup, manual, settle], branchPrefix: 'fixture/' }),
  )
  assert.equal(
    (await request(projectRoute + '/config', { expectedRevision: revision, sha256: config.sha256 }))
      .status,
    409,
  )
  const nextConfig = await ok(projectRoute + '/config')

  revision = (
    await ok(projectRoute + '/config', { expectedRevision: revision, sha256: nextConfig.sha256 })
  ).revision

  return {
    root,
    teamId,
    request,
    ok,
    user,
    computer,
    runtimeId,
    git,
    conversation,
    workspace,
    project,
    settings,
    body,
    getTask,
    chatResult,
    launch,
    setup,
  }
}
