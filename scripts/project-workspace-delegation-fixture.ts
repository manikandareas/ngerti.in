import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareDelegationParent() {
  assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
  assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
    teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const { ok } = fixtureApi(token, teamId)
  const account = await ok('/auth/me')
  const user = account.user ?? account

  assert.equal(user.email, 'project-e2e@example.test')
  const scope = { ownerId: user.id, teamId },
    computer = { ownerId: user.id, deviceId: 'project-e2e-mac' },
    runtimeId = `local_${user.id}_project-e2e-mac_codex`
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()
  const source = resolve(root, 'folders', 'delegation-' + randomUUID())

  await mkdir(source, { recursive: true })
  git(source, 'init', '-q', '-b', 'main')
  git(source, 'config', 'user.name', 'Project E2E')
  git(source, 'config', 'user.email', 'project-e2e@example.test')
  await writeFile(resolve(source, 'file.txt'), 'root\n')
  git(source, 'add', '-A')
  git(source, 'commit', '-qm', 'root')
  const project = await ok(
    '/agent/projects',
    { deviceId: computer.deviceId, rootPath: source, name: 'Delegation E2E ' + Date.now() },
    'POST',
    201,
  )
  const parentId = randomUUID()

  await ok('/agent/chat', {
    id: parentId,
    streamId: randomUUID(),
    teamId,
    runtimeId,
    workspace: {
      kind: 'folder',
      path: source,
      projectId: project.id,
      selection: { mode: 'worktree' },
    },
    messages: [
      { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Delegation fixture' }] },
    ],
  })
  const route = (id: string) => '/agent/conversations/' + id
  const parent = await ok(route(parentId))
  const parentPath = parent.workspace.path

  assert.ok(parentPath.startsWith(resolve(root, 'host-home/.ngertiin/project-worktrees') + '/'))
  await writeFile(resolve(parentPath, 'file.txt'), 'parent committed\n')
  git(parentPath, 'add', 'file.txt')
  git(parentPath, 'commit', '-qm', 'parent commit')
  await writeFile(resolve(parentPath, 'draft.txt'), 'unsaved parent work')
  let rpcId = 0
  const tool = async (sessionId: string, name: string, args: Record<string, unknown>) => {
    const r = await ok('/agent-sessions/' + sessionId + '/teams/' + teamId + '/mcp-tools', {
      jsonrpc: '2.0',
      id: ++rpcId,
      method: 'tools/call',
      params: { name, arguments: { label: 'Delegation fixture', ...args } },
    })

    if (r.error) throw new Error(JSON.stringify(r.error))

    return r.result
  }

  return {
    root,
    teamId,
    ok,
    user,
    scope,
    computer,
    runtimeId,
    git,
    source,
    project,
    parentId,
    route,
    parent,
    parentPath,
    tool,
  }
}
