import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function connectComputers() {
  assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
  assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
    teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const remote = (await readFile(resolve(root, 'ssh-remote-fixture-path'), 'utf8')).trim()

  assert.match(remote, /^\/home\/manik\/\.ngertiin-project-e2e\.[A-Za-z0-9]+$/)
  const { request, ok } = fixtureApi(token, teamId, { readText: true })
  const profile = await ok('/auth/me'),
    user = profile.user ?? profile

  assert.equal(user.email, 'project-e2e@example.test')
  const mac = { ownerId: user.id, deviceId: 'project-e2e-native' },
    linux = { ownerId: user.id, deviceId: 'project-e2e-linux' }
  const macRuntime = `local_${user.id}_${mac.deviceId}`,
    linuxRuntime = `local_${user.id}_${linux.deviceId}`
  const ssh = (command: string) =>
    execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'manik', command], {
      encoding: 'utf8',
    }).trimEnd()
  const quote = (str: string) => "'" + str.replaceAll("'", "'\\''") + "'"
  const route = (sid: string) => '/agent/conversations/' + sid
  const workspace = (sid: string) => route(sid) + '/project-workspace'
  const eventual = async <T>(fn: () => Promise<T>, done: (v: T) => boolean, timeout = 80000) => {
    let last: T
    const end = Date.now() + timeout

    do {
      last = await fn()
      if (done(last)) return last
      await Bun.sleep(400)
    } while (Date.now() < end)
    throw new Error('Timed out: ' + JSON.stringify(last!).slice(0, 1200))
  }
  const pathInRemote = (path: string) => {
    assert.ok(path.startsWith(remote + '/home/'))

    return quote(path)
  }
  const readRemote = (path: string) => ssh('cat -- ' + pathInRemote(path)) + '\n'
  const remoteExists = (path: string) =>
    ssh('if test -e ' + pathInRemote(path) + '; then printf yes; else printf no; fi') === 'yes'
  const fixturePath = resolve(root, 'ssh-project-ui-fixture.json')
  const mode = process.argv.at(-1)

  return {
    root,
    teamId,
    remote,
    request,
    ok,
    user,
    mac,
    linux,
    macRuntime,
    linuxRuntime,
    ssh,
    route,
    workspace,
    eventual,
    pathInRemote,
    readRemote,
    remoteExists,
    fixturePath,
    mode,
  }
}

export async function startWorkspaceTasks(computers: Awaited<ReturnType<typeof connectComputers>>) {
  const {
    root,
    teamId,
    remote,
    request,
    ok,
    user,
    mac,
    linux,
    macRuntime,
    linuxRuntime,
    ssh,
    route,
    workspace,
    eventual,
    pathInRemote,
    readRemote,
    remoteExists,
    fixturePath,
  } = computers

  assert.equal(ssh('uname -s'), 'Linux')
  assert.equal(ssh('uname -m'), 'x86_64')
  const macRoot = resolve(root, 'folders', 'ssh-mac-' + randomUUID()),
    linuxRoot = remote + '/home/repos/ssh-linux-' + randomUUID()

  await mkdir(macRoot, { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', macRoot, ...args], { encoding: 'utf8' })

  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Project E2E')
  git('config', 'user.email', 'project-e2e@example.test')
  await writeFile(resolve(macRoot, 'base.txt'), 'mac root\n')
  git('add', '-A')
  git('commit', '-qm', 'fixture')
  ssh(
    'set -eu; d=' +
      pathInRemote(linuxRoot) +
      '; mkdir -p -- "$d"; git -C "$d" init -q -b main; git -C "$d" config user.name "Project E2E"; git -C "$d" config user.email project-e2e@example.test; printf "linux root\\n" > "$d/base.txt"; git -C "$d" add -A; git -C "$d" commit -qm fixture',
  )
  const m = await ok(
    '/agent/projects',
    { deviceId: mac.deviceId, rootPath: macRoot, name: 'SSH Mac ' + randomUUID().slice(0, 8) },
    'POST',
    201,
  )
  const l = await ok(
    '/agent/projects',
    {
      deviceId: linux.deviceId,
      rootPath: linuxRoot,
      name: 'SSH Linux ' + randomUUID().slice(0, 8),
    },
    'POST',
    201,
  )

  assert.equal(m.rootPath, macRoot)
  assert.equal(l.rootPath, linuxRoot)
  assert.equal(
    (await request('/agent/projects', { deviceId: mac.deviceId, rootPath: linuxRoot })).status,
    409,
  )
  assert.equal(
    (await request('/agent/projects', { deviceId: linux.deviceId, rootPath: macRoot })).status,
    409,
  )
  const body = (project: any, runtimeId: string, text: string) => ({
    id: randomUUID(),
    streamId: randomUUID(),
    teamId,
    runtimeId,
    agentRuntime: 'claude-code',
    workspace: {
      kind: 'folder',
      projectId: project.id,
      path: project.rootPath,
      selection: { mode: 'worktree' },
    },
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
  })
  const one = body(m, macRuntime, 'Mac SSH protocol fixture'),
    two = body(l, linuxRuntime, 'Linux SSH protocol fixture')
  const [first, second] = await Promise.all([
    request('/agent/chat', one),
    request('/agent/chat', two),
  ])

  for (const r of [first, second]) {
    assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 1000))
    assert.ok(String(r.data).includes('Fixture interactive result.'), String(r.data).slice(-1400))
  }
  const task = await ok(route(one.id)),
    other = await ok(route(two.id))
  const macCwd = task.workspace.path,
    linuxOtherCwd = other.workspace.path

  assert.ok(macCwd.startsWith(resolve(root, 'native-host-home/.ngertiin/project-worktrees') + '/'))
  assert.ok(linuxOtherCwd.startsWith(remote + '/home/.ngertiin/project-worktrees/'))
  assert.equal(
    await readFile(resolve(macCwd, 'interactive.txt'), 'utf8'),
    'fixture interactive edit\n',
  )
  assert.equal(readRemote(linuxOtherCwd + '/interactive.txt'), 'fixture interactive edit\n')
  const checkpoint = async (sid: string, stream: string) => {
    const rows = await eventual(
      () => ok(workspace(sid) + '/runs'),
      (rows) => rows.some((r: any) => r.streamId === stream && r.state === 'ready'),
    )
    const row = rows.find((r: any) => r.streamId === stream)

    assert.equal(row.origin, 'interactive')
    assert.equal(row.baselineKind, 'before_prompt')

    return row
  }
  const [macRun, linuxOtherRun] = await Promise.all([
    checkpoint(one.id, one.streamId),
    checkpoint(two.id, two.streamId),
  ])

  for (const [sid, r] of [
    [one.id, macRun],
    [two.id, linuxOtherRun],
  ] as const) {
    const patch = await ok(
      workspace(sid) + '/diff?mode=run&runId=' + r.id + '&path=interactive.txt',
    )

    assert.ok(patch.patch.includes('+fixture interactive edit'))
  }
  const linuxFile = await ok(workspace(two.id) + '/file?path=base.txt')

  assert.equal(linuxFile.text, 'linux root\n')
  await ok(workspace(two.id) + '/file', {
    operationId: randomUUID(),
    path: 'remote-only.txt',
    expectedRevision: null,
    text: 'independent Linux checkout\n',
  })
  assert.equal(readRemote(linuxOtherCwd + '/remote-only.txt'), 'independent Linux checkout\n')
  assert.equal(await stat(resolve(macCwd, 'remote-only.txt')).catch(() => null), null)
  console.log(
    'Two real Computers concurrently executed ACP fixture prompts, captured separate actual Git diffs, and kept files isolated across macOS and manik Linux.',
  )

  return {
    teamId,
    remote,
    request,
    ok,
    user,
    mac,
    linux,
    macRuntime,
    linuxRuntime,
    route,
    workspace,
    readRemote,
    remoteExists,
    fixturePath,
    macRoot,
    linuxRoot,
    m,
    l,
    one,
    macCwd,
    linuxOtherCwd,
    checkpoint,
    macRun,
  }
}
