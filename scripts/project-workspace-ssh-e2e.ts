// Real, separate macOS and SSH-connected Linux Computers. The existing ACP
// client and actual Git/files/checkpoint APIs run against an explicit protocol
// fixture on both machines; there is no real provider billing or model call.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const remote = (await readFile(resolve(root, 'ssh-remote-fixture-path'), 'utf8')).trim()

assert.match(remote, /^\/home\/manik\/\.ngertiin-project-e2e\.[A-Za-z0-9]+$/)
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const res = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return {
    status: res.status,
    data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text(),
  }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data).slice(0, 1000))

  return r.data
}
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

if (mode === 'start') {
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
  const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
  const { liveAttachment } = await import('../apps/server/src/lib/agent/db/shared')

  await connectDb()
  try {
    const filter = { sessionId: one.id, userId: user.id, teamId }
    const original = await db().collection('agent_conversations').findOne(filter)
    const nativeBefore = liveAttachment(original as never)?.openabSessionId

    assert.ok(nativeBefore)
    const preview = await ok(
      route(one.id) + '/runtime-move?runtimeId=' + encodeURIComponent(linuxRuntime),
    )

    assert.ok(preview.projectDestination.projects.some((p: any) => p.id === l.id))
    assert.ok(!preview.projectDestination.projects.some((p: any) => p.id === m.id))
    assert.equal(
      (await request(route(one.id) + '/runtime', { runtimeId: linuxRuntime })).status,
      409,
    )
    assert.equal(
      (
        await request(route(one.id) + '/runtime', {
          runtimeId: linuxRuntime,
          projectMove: {
            operationId: randomUUID(),
            projectId: m.id,
            selection: { mode: 'worktree' },
          },
        })
      ).status,
      409,
    )
    const move = {
      runtimeId: linuxRuntime,
      projectMove: { operationId: randomUUID(), projectId: l.id, selection: { mode: 'worktree' } },
    }
    const moved = await ok(route(one.id) + '/runtime', move)

    assert.equal(moved.workspace.computer.deviceId, linux.deviceId)
    assert.equal(moved.workspace.projectId, l.id)
    const linuxCwd = moved.workspace.path

    assert.ok(linuxCwd.startsWith(remote + '/home/.ngertiin/project-worktrees/'))
    assert.notEqual(linuxCwd, linuxOtherCwd)
    assert.equal(readRemote(linuxCwd + '/base.txt'), 'linux root\n')
    assert.equal(remoteExists(linuxCwd + '/interactive.txt'), false)
    // A stale editor may know a revision that happens to match the new file.
    // Its original Computer/workspace receipt must still fence every mutation.
    const staleBinding = {
      path: macCwd,
      workspaceId: original?.workspace?.workspaceId,
      computer: mac,
    }
    const currentBinding = {
      path: linuxCwd,
      workspaceId: moved.workspace.workspaceId,
      computer: linux,
    }
    const currentFile = await ok(
      workspace(one.id) +
        '/file?' +
        new URLSearchParams({
          path: 'base.txt',
          expectedWorkspace: JSON.stringify(currentBinding),
        }),
    )
    const staleRead = await request(
      workspace(one.id) +
        '/file?' +
        new URLSearchParams({ path: 'base.txt', expectedWorkspace: JSON.stringify(staleBinding) }),
    )

    assert.equal(staleRead.status, 409)
    assert.equal(staleRead.data.error.code, 'project_workspace_changed')
    for (const [endpoint, input] of [
      [
        'file',
        {
          operationId: randomUUID(),
          path: 'base.txt',
          expectedRevision: currentFile.revision,
          text: 'must not write\n',
          expectedWorkspace: staleBinding,
        },
      ],
      [
        'git',
        {
          operationId: randomUUID(),
          action: 'stage',
          paths: ['base.txt'],
          expectedWorkspace: staleBinding,
        },
      ],
      [
        'action',
        { operationId: randomUUID(), actionId: 'stale-action', expectedWorkspace: staleBinding },
      ],
    ] as const) {
      const rejected = await request(workspace(one.id) + '/' + endpoint, input)

      assert.equal(rejected.status, 409)
      assert.equal(rejected.data.error.code, 'project_workspace_changed')
    }
    assert.equal(readRemote(linuxCwd + '/base.txt'), 'linux root\n')
    console.log(
      'Stale Mac workspace binding cannot read or mutate the new Linux checkout, even with its exact current file revision.',
    )

    assert.equal((await ok(route(one.id) + '/runtime', move)).workspace.path, linuxCwd)
    const oldDiff = await ok(
      workspace(one.id) + '/diff?mode=run&runId=' + macRun.id + '&path=interactive.txt',
    )

    assert.ok(oldDiff.patch.includes('+fixture interactive edit'))
    assert.equal(
      (
        await request(workspace(one.id) + '/restore-preview', {
          source: 'run',
          runId: macRun.id,
          stage: 'start',
        })
      ).status,
      409,
    )
    const afterMove = await db().collection('agent_conversations').findOne(filter)

    assert.equal(afterMove?.workspaceHistory?.length, 1)
    assert.equal(afterMove?.workspaceHistory?.[0]?.workspace?.path, macCwd)
    assert.equal(liveAttachment(afterMove as never), null)
    const follow = {
      id: one.id,
      streamId: randomUUID(),
      teamId,
      runtimeId: linuxRuntime,
      agentRuntime: 'claude-code',
      messages: [
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Remote follow-up on the same Task' }],
        },
      ],
    }
    const answer = await request('/agent/chat', follow)

    assert.equal(answer.status, 200)
    assert.ok(
      String(answer.data).includes('Fixture interactive result.'),
      String(answer.data).slice(-1400),
    )
    const remoteRun = await checkpoint(one.id, follow.streamId)

    assert.equal(readRemote(linuxCwd + '/interactive.txt'), 'fixture interactive edit\n')
    assert.ok(
      (
        await ok(
          workspace(one.id) + '/diff?mode=run&runId=' + remoteRun.id + '&path=interactive.txt',
        )
      ).patch.includes('+fixture interactive edit'),
    )
    const current = await db().collection('agent_conversations').findOne(filter),
      nativeAfter = liveAttachment(current as never)?.openabSessionId

    assert.ok(nativeAfter)
    assert.notEqual(nativeAfter, nativeBefore)
    const detail = await ok(route(one.id))

    assert.equal(
      detail.messages.filter((x: any) => x.role === 'user' && x.id === one.messages[0].id).length,
      1,
    )
    assert.equal(
      detail.messages.filter((x: any) => x.role === 'user' && x.id === follow.messages[0].id)
        .length,
      1,
    )
    assert.equal(
      await readFile(resolve(macCwd, 'interactive.txt'), 'utf8'),
      'fixture interactive edit\n',
    )
    assert.equal(remoteExists(linuxRoot + '/interactive.txt'), false)
    assert.equal(readRemote(linuxOtherCwd + '/remote-only.txt'), 'independent Linux checkout\n')
    await writeFile(
      fixturePath,
      JSON.stringify({
        sessionId: one.id,
        macProject: m.id,
        linuxProject: l.id,
        macRuntime,
        linuxRuntime,
        macCwd,
        linuxCwd,
        linuxOtherCwd,
        macRoot,
        linuxRoot,
        macRunId: macRun.id,
        linuxRunId: remoteRun.id,
        macProjectName: m.name,
        linuxProjectName: l.name,
      }),
    )
    console.log(
      'Explicit Mac → SSH Linux move preserved history and old checkpoint; a new actual ACP fixture session attached to the remote worktree, produced a new diff, and left the independent Linux worktree unchanged.',
    )
  } finally {
    await closeDb()
  }
} else if (mode === 'offline') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))
  const no = await request(workspace(f.sessionId) + '/file?path=base.txt')

  assert.equal(no.status, 409, JSON.stringify(no.data))
  assert.equal(no.data.error.code, 'project_computer_unavailable')
  const old = await ok(
    workspace(f.sessionId) + '/diff?mode=run&runId=' + f.macRunId + '&path=interactive.txt',
  )

  assert.ok(old.patch.includes('+fixture interactive edit'))
  assert.equal((await ok(route(f.sessionId))).workspace.path, f.linuxCwd)
  console.log(
    'Linux fixture tunnel offline: remote file read refused, no fallback or binding change; old Mac run remains reviewable.',
  )
} else if (mode === 'reconnected') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))
  const r = await ok(workspace(f.sessionId) + '/file?path=base.txt')

  assert.equal(r.text, 'linux root\n')
  assert.equal(readRemote(f.linuxCwd + '/interactive.txt'), 'fixture interactive edit\n')
  assert.ok(
    (
      await ok(
        workspace(f.sessionId) + '/diff?mode=run&runId=' + f.linuxRunId + '&path=interactive.txt',
      )
    ).patch.includes('+fixture interactive edit'),
  )
  console.log(
    'Actual SSH tunnel reconnected: same remote checkout and historical Git checkpoint remained readable without creating another workspace.',
  )
} else throw new Error('Use start, offline or reconnected')
