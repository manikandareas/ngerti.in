// Cross-device move of a real native Codex Task, then a real new attachment on Linux.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
const root = resolve('.dev/project-workspace-e2e')
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const linux = JSON.parse(await readFile(resolve(root, 'live-codex-linux-fixture.json'), 'utf8'))
const remote = (await readFile(resolve(root, 'real-codex-linux-path'), 'utf8')).trim()

assert.match(remote, /^\/home\/manik\/\.ngertiin-real-codex-e2e\.[A-Za-z0-9]+$/)
const id = process.argv[2]

assert.ok(id)
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  expected = 200,
) => {
  const r = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(300000),
  })
  const d = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()

  assert.equal(r.status, expected, JSON.stringify(d).slice(0, 1000))

  return d
}
const me = await request('/auth/me'),
  user = me.user ?? me

assert.equal(user.email, 'project-e2e@example.test')
const from = `local_${user.id}_project-e2e-codex-mac_codex`,
  to = `local_${user.id}_project-e2e-codex-linux_codex`
const route = '/agent/conversations/' + id,
  w = route + '/project-workspace'
const original = await request(route),
  cwd = original.workspace.path

assert.equal(original.runtimeId, from)
assert.ok(
  cwd.startsWith(resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/'),
)
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
const ssh = (...args: string[]) =>
  execFileSync(
    'ssh',
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'manik', args.map(quote).join(' ')],
    { encoding: 'utf8' },
  ).trimEnd()
const oldFile = await readFile(resolve(cwd, 'attachment-proof.txt'), 'utf8')
const oldRun = (await request(w + '/runs')).find((r: any) => r.state === 'ready' && r.id)
const runRows = await request(w + '/runs')
let historical

for (const run of runRows) {
  if (run.state !== 'ready') continue
  const diff = await request(w + '/diff?mode=run&runId=' + run.id)

  if (diff.files.some((f: any) => f.path === 'attachment-proof.txt')) {
    historical = run
    break
  }
}
assert.ok(historical && oldRun)
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { liveAttachment } = await import('../apps/server/src/lib/agent/db/shared')

await connectDb()
try {
  const filter = { sessionId: id, teamId, userId: user.id }
  const nativeBefore = liveAttachment(
    (await db().collection('agent_conversations').findOne(filter)) as never,
  )?.openabSessionId

  assert.ok(nativeBefore)
  const preview = await request(route + '/runtime-move?runtimeId=' + encodeURIComponent(to))

  assert.ok(preview.projectDestination.projects.some((p: any) => p.id === linux.project.id))
  await request(route + '/runtime', { runtimeId: to }, 'POST', 409)
  const operation = {
    runtimeId: to,
    projectMove: {
      operationId: randomUUID(),
      projectId: linux.project.id,
      selection: { mode: 'worktree' },
    },
  }
  const moved = await request(route + '/runtime', operation)
  const target = moved.workspace.path

  assert.ok(target.startsWith(remote + '/host-home/.ngertiin/project-worktrees/'))
  assert.equal(moved.workspace.projectId, linux.project.id)
  assert.ok(!linux.paths.includes(target))
  assert.equal((await request(route + '/runtime', operation)).workspace.path, target)
  assert.deepEqual(
    (await request(route)).messages.map((m: any) => m.id),
    original.messages.map((m: any) => m.id),
  )
  const oldPatch = await request(
    w + '/diff?mode=run&runId=' + historical.id + '&path=attachment-proof.txt',
  )

  assert.ok(oldPatch.patch.includes('+' + oldFile.trimEnd()))
  assert.equal(await readFile(resolve(cwd, 'attachment-proof.txt'), 'utf8'), oldFile)
  assert.equal(ssh('git', '-C', target, 'status', '--porcelain'), '')
  const streamId = randomUUID(),
    messageId = randomUUID()

  console.log('Actual move confirmed; starting real Linux Codex continuation:', id, streamId)
  await request('/agent/chat', {
    id,
    streamId,
    teamId,
    runtimeId: to,
    agentRuntime: 'codex',
    messages: [
      {
        id: messageId,
        role: 'user',
        parts: [
          {
            type: 'text',
            text: 'Authorized disposable destination checkout test. In your current checkout only create moved-live.txt containing REMOTE_MOVE_DONE plus newline. Do not copy old Mac files or inspect personal files, network, other directories, MCP or other agents. Reply REMOTE_MOVE_DONE.',
          },
        ],
      },
    ],
  })
  let task, run

  for (let i = 0; i < 160; i++) {
    task = await request(route)
    run = (await request(w + '/runs')).find((r: any) => r.streamId === streamId)
    if (
      run?.state === 'ready' &&
      task.messages.some(
        (m: any) =>
          m.role === 'assistant' &&
          m.parts.some((p: any) => p.type === 'text' && p.text.includes('REMOTE_MOVE_DONE')),
      )
    )
      break
    await Bun.sleep(500)
  }
  assert.equal(run?.state, 'ready')
  const nativeAfter = liveAttachment(
    (await db().collection('agent_conversations').findOne(filter)) as never,
  )?.openabSessionId

  assert.ok(nativeAfter && nativeAfter !== nativeBefore)
  assert.equal(task.workspace.path, target)
  assert.equal(ssh('cat', target + '/moved-live.txt'), 'REMOTE_MOVE_DONE')
  assert.equal(await readFile(resolve(cwd, 'moved-live.txt'), 'utf8').catch(() => null), null)
  assert.equal(await readFile(resolve(cwd, 'attachment-proof.txt'), 'utf8'), oldFile)
  assert.deepEqual(
    (await request(w + '/diff?mode=run&runId=' + run.id)).files.map((f: any) => f.path),
    ['moved-live.txt'],
  )
  assert.ok(
    (
      await request(w + '/diff?mode=run&runId=' + historical.id + '&path=attachment-proof.txt')
    ).patch.includes('+' + oldFile.trimEnd()),
  )
  console.log(
    'Actual Mac → SSH Linux Task move created a fresh native Codex session, real new Git diff, original transcript and previous Mac checkpoint preserved.',
  )
} finally {
  await closeDb()
}
