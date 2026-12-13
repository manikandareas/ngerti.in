import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareBackgroundFixture() {
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
  const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const fixturePath = resolve(root, 'background-ui-fixture.json')
  const fixtureConfig = resolve(root, 'move-host-home/.gitconfig')
  const backupPath = resolve(root, 'background-gitconfig-backup.json')
  const { request, ok } = fixtureApi(token, teamId)
  const account = await ok('/auth/me'),
    user = account.user ?? account

  assert.equal(user.email, 'project-e2e@example.test')
  const deviceId = 'project-e2e-move-one',
    runtimeId = `local_${user.id}_${deviceId}_codex`
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
  const createRepo = async (prefix: string, bytes = Buffer.from('project fixture\n')) => {
    const path = resolve(root, 'folders', prefix + '-' + randomUUID())

    await mkdir(path, { recursive: true })
    git(path, 'init', '-q', '-b', 'main')
    git(path, 'config', 'user.name', 'Project E2E')
    git(path, 'config', 'user.email', 'project-e2e@example.test')
    await writeFile(resolve(path, 'source.bin'), bytes)
    git(path, 'add', '-A')
    git(path, 'commit', '-qm', 'initial')

    return path
  }
  const createTaskProject = async (name: string, command: string) => {
    const path = await createRepo('background-setup')
    let p = await ok('/agent/projects', { deviceId, rootPath: path, name }, 'POST', 201)

    p = await ok(
      '/agent/projects/' + p.id,
      {
        expectedRevision: p.revision,
        settings: {
          actions: [{ id: 'setup', name: 'Slow fixture setup', command, runOnSetup: true }],
        },
      },
      'PATCH',
    )

    return p
  }
  const bodyFor = (project: any) => ({
    id: randomUUID(),
    streamId: randomUUID(),
    teamId,
    runtimeId,
    workspace: {
      kind: 'folder',
      projectId: project.id,
      path: project.rootPath,
      selection: { mode: 'worktree' },
    },
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'Background setup E2E fixture only.' }],
      },
    ],
  })
  const taskRoute = (body: any) => '/agent/conversations/' + body.id
  const prep = (body: any) => taskRoute(body) + '/project-workspace/preparation'
  const eventual = async <T>(
    fn: () => Promise<T>,
    success: (t: T) => boolean,
    timeout = 90_000,
  ) => {
    const until = Date.now() + timeout
    let last: T

    do {
      last = await fn()
      if (success(last)) return last
      await Bun.sleep(500)
    } while (Date.now() < until)
    throw new Error('Fixture timed out: ' + JSON.stringify(last!))
  }

  return {
    root,
    fixturePath,
    fixtureConfig,
    backupPath,
    request,
    ok,
    deviceId,
    createRepo,
    createTaskProject,
    bodyFor,
    taskRoute,
    prep,
    eventual,
  }
}
