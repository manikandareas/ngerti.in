import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, symlink, chmod, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareRepositoryLayouts() {
  assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
  assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
    teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()

  const { request, ok } = fixtureApi(token, teamId)
  const account = await ok('/auth/me')
  const user = account.user ?? account

  assert.equal(user.email, 'project-e2e@example.test')
  const scope = { ownerId: user.id, teamId },
    computer = { ownerId: user.id, deviceId: 'project-e2e-mac' }
  const runtimeId = `local_${user.id}_project-e2e-mac_codex`
  const projectRoot = resolve(root, 'folders', 'multi-' + randomUUID())
  const A = 'apps/web',
    B = 'services/api'
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()

  for (const [relativePath, branch] of [
    [A, 'frontend-base'],
    [B, 'backend-base'],
  ] as const) {
    const cwd = resolve(projectRoot, relativePath)

    await mkdir(cwd, { recursive: true })
    git(cwd, 'init', '-q', '-b', 'main')
    git(cwd, 'config', 'user.name', 'Project E2E')
    git(cwd, 'config', 'user.email', 'project-e2e@example.test')
    await writeFile(resolve(cwd, 'README.md'), relativePath + '\n')
    await writeFile(resolve(cwd, '.gitignore'), 'ignored.txt\n')
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-qm', 'root')
    git(cwd, 'switch', '-c', branch)
    await writeFile(resolve(cwd, 'base.txt'), branch)
    git(cwd, 'add', 'base.txt')
    git(cwd, 'commit', '-qm', 'base')
    git(cwd, 'switch', 'main')
  }
  await mkdir(resolve(projectRoot, 'notes'))
  await writeFile(resolve(projectRoot, 'notes/shared.txt'), 'outside Git repositories')
  await symlink(resolve(projectRoot, A), resolve(projectRoot, 'alias'))
  const project = await ok(
    '/agent/projects',
    { deviceId: computer.deviceId, rootPath: projectRoot, name: 'Multi E2E ' + Date.now() },
    'POST',
    201,
  )
  const projectRoute = '/agent/projects/' + project.id
  const discovery = await ok(projectRoute + '/repositories')

  assert.deepEqual(discovery.folders, [A, B])
  assert.ok(!discovery.folders.includes('alias'))
  const reject = await request(
    projectRoute,
    { expectedRevision: project.revision, settings: { repositoryFolders: [A, A + '/nested'] } },
    'PATCH',
  )

  assert.equal(reject.status, 400)
  assert.equal(
    (
      await request(
        projectRoute,
        { expectedRevision: project.revision, settings: { repositoryFolders: ['alias'] } },
        'PATCH',
      )
    ).status,
    409,
  )
  const saved = await ok(
    projectRoute,
    {
      expectedRevision: project.revision,
      settings: {
        repositoryFolders: [B, A],
        workspaceMode: 'worktree',
        actions: [{ id: 'pwd', name: 'Print repository cwd', command: 'pwd -P' }],
      },
    },
    'PATCH',
  )

  assert.deepEqual(saved.settings.repositoryFolders, [A, B])
  const options = await ok(projectRoute + '/checkouts')

  assert.equal(options.canWorktree, true)
  assert.deepEqual(
    options.repositories.map((row: { relativePath: string }) => row.relativePath),
    [A, B],
  )
  assert.ok(options.repositories[0].refs.includes('refs/heads/frontend-base'))
  assert.ok(options.repositories[1].refs.includes('refs/heads/backend-base'))
  const route = (id: string) => '/agent/conversations/' + id
  const w = (id: string) => route(id) + '/project-workspace'
  const body = (selection: unknown) => ({
    id: randomUUID(),
    streamId: randomUUID(),
    teamId,
    runtimeId,
    workspace: { kind: 'folder', path: project.rootPath, projectId: project.id, selection },
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'Multi-repository workspace fixture' }],
      },
    ],
  })
  const launch = async (input: ReturnType<typeof body>) => {
    await ok('/agent/chat', input)
    const detail = await ok(route(input.id))

    assert.equal(detail.workspace.state, 'ready')
    assert.equal(
      detail.messages.filter((message: { role: string }) => message.role === 'user').length,
      1,
    )

    return detail.workspace
  }
  const select = {
    mode: 'worktree',
    baseRefs: { [A]: 'refs/heads/frontend-base', [B]: 'refs/heads/backend-base' },
  }
  const firstBody = body(select),
    secondBody = body({ mode: 'worktree' }),
    rootBody = body({ mode: 'root' })
  const [first, second, shared] = await Promise.all([
    launch(firstBody),
    launch(secondBody),
    launch(rootBody),
  ])

  assert.notEqual(first.path, second.path)
  assert.equal(shared.path, projectRoot)
  const layout = await ok(w(firstBody.id) + '/repositories')

  assert.deepEqual(
    layout.repositories.map((row: { relativePath: string }) => row.relativePath),
    [A, B],
  )
  assert.equal(layout.shared, false)
  assert.equal((await ok(w(rootBody.id) + '/repositories')).shared, true)
  assert.equal(
    git(resolve(first.path, A), 'rev-parse', 'HEAD'),
    git(resolve(projectRoot, A), 'rev-parse', 'refs/heads/frontend-base'),
  )
  assert.equal(
    git(resolve(first.path, B), 'rev-parse', 'HEAD'),
    git(resolve(projectRoot, B), 'rev-parse', 'refs/heads/backend-base'),
  )
  assert.equal(await readFile(resolve(first.path, A, 'base.txt'), 'utf8'), 'frontend-base')
  assert.equal(await readFile(resolve(first.path, B, 'base.txt'), 'utf8'), 'backend-base')
  await assert.rejects(readFile(resolve(first.path, 'notes/shared.txt')), { code: 'ENOENT' })
  assert.equal((await launch(firstBody)).path, first.path)
  const reuse = body({ mode: 'existing', path: second.path })

  assert.equal((await launch(reuse)).workspaceId, second.workspaceId)
  const invalid = body({ mode: 'worktree', baseRefs: { [A]: 'HEAD', [B]: 'refs/heads/absent' } })

  assert.equal((await request('/agent/chat', invalid)).status, 409)
  const invalidTask = await ok(route(invalid.id))

  assert.equal(invalidTask.workspace.state, 'failed')
  assert.equal(invalidTask.messages[0].id, invalid.messages[0]!.id)
  assert.equal(
    git(resolve(projectRoot, A), 'worktree', 'list', '--porcelain')
      .split('\n')
      .filter((line) => line.startsWith('worktree ')).length,
    3,
  )
  console.log(
    'Discovered and configured separate Git roots, real concurrent layout, independent refs, shared root, existing reuse and all-repo preflight passed',
  )

  const hook = resolve(projectRoot, B, '.git/hooks/post-checkout')

  await writeFile(hook, '#!/bin/sh\nexit 1\n')
  await chmod(hook, 0o755)
  const compensated = body(select)
  const fail = await request('/agent/chat', compensated)

  assert.equal(fail.status, 409, JSON.stringify(fail.data))
  assert.equal(fail.data.error.code, 'project_layout_compensated')
  const prep = await ok(w(compensated.id) + '/preparation')

  assert.equal(prep.state, 'failed')
  assert.equal(await stat(prep.path).catch(() => null), null)
  await rm(hook)
  assert.equal((await ok(w(compensated.id) + '/retry-preparation', undefined, 'POST')).retried, 1)
  const retry = await launch({ ...compensated, streamId: randomUUID() })

  assert.equal(retry.path, prep.path)
  assert.ok(git(resolve(retry.path, A), 'branch', '--show-current').endsWith('-r1'))
  assert.equal((await ok(route(compensated.id))).messages[0].id, compensated.messages[0]!.id)
  await writeFile(hook, '#!/bin/sh\nprintf precious > ignored.txt\nexit 1\n')
  await chmod(hook, 0o755)
  const partial = body(select)
  const incomplete = await request('/agent/chat', partial)

  assert.equal(incomplete.status, 409, JSON.stringify(incomplete.data))
  assert.equal(incomplete.data.error.code, 'project_layout_partial')
  const partialPrep = await ok(w(partial.id) + '/preparation')

  assert.equal(await readFile(resolve(partialPrep.path, B, 'ignored.txt'), 'utf8'), 'precious')
  assert.equal((await ok(w(partial.id) + '/retry-preparation', undefined, 'POST')).retried, 0)
  await rm(hook)
  console.log(
    'Clean partial layout compensated and explicitly retried; dirty/ignored partial checkout preserved and not replayed',
  )

  return {
    root,
    request,
    ok,
    scope,
    computer,
    runtimeId,
    projectRoot,
    A,
    B,
    git,
    project,
    projectRoute,
    saved,
    w,
    body,
    launch,
    firstBody,
    first,
    shared,
  }
}
