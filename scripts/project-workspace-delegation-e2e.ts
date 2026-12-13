// Actual authenticated tool RPC, API, Mongo, Computer tunnel and Git. No model provider is connected.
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

  if (!res.headers.get('content-type')?.includes('json')) {
    await res.body?.cancel()

    return { status: res.status, data: null }
  }

  return { status: res.status, data: await res.json() }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const r = await request(path, body, method)

  assert.equal(r.status, expected, path + ': ' + JSON.stringify(r.data))

  return r.data
}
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
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { acquireCheckoutLease } =
  await import('../apps/server/src/lib/agent/projects/checkout-leases')
const { delegationThreadId } = await import('../apps/server/src/lib/agent/thread-delegation')
const actor = { ...scope, userId: scope.ownerId, sessionId: parentId, locale: 'en' }
const args = (mode: 'inherit' | 'isolated', requestId: string) => ({
  title: 'Delegated ' + mode,
  prompt: 'Make a local fixture edit.',
  requestId,
  workspaceMode: mode,
})

await connectDb()
try {
  const lease = await acquireCheckoutLease(
    scope,
    {
      sessionId: parentId,
      runtimeId,
      projectId: project.id,
      workspaceId: parent.workspace.workspaceId,
      path: parentPath,
      repositoryRoot: parentPath,
      computer,
    },
    'run',
    randomUUID(),
  )
  let sharedId: string

  try {
    const a = args('isolated', randomUUID())
    const isolatedId = delegationThreadId(actor, a.requestId)
    const response = await tool(parentId, 'create_thread', a)
    const child = await ok(route(isolatedId))

    assert.equal(child.parentSessionId, parentId)
    assert.equal(child.workspace.state, 'ready', JSON.stringify(response))
    assert.notEqual(child.workspace.path, parentPath)
    assert.equal(child.workspace.projectId, project.id)
    assert.equal(
      git(child.workspace.path, 'rev-parse', 'HEAD'),
      git(parentPath, 'rev-parse', 'HEAD'),
    )
    assert.equal(await stat(resolve(child.workspace.path, 'draft.txt')).catch(() => null), null)
    await writeFile(resolve(child.workspace.path, 'child.txt'), 'independent')
    assert.equal(await stat(resolve(parentPath, 'child.txt')).catch(() => null), null)
    const retry = await tool(parentId, 'create_thread', a)
    const same = await ok(route(isolatedId))

    assert.equal(same.workspace.path, child.workspace.path, JSON.stringify(retry))
    assert.equal(
      (await tool(parentId, 'create_thread', { ...a, workspaceMode: 'inherit' })).isError,
      true,
    )
    assert.equal(
      (await tool(parentId, 'create_thread', { ...a, prompt: 'Changed prompt' })).isError,
      true,
    )
    const b = args('inherit', randomUUID())

    sharedId = delegationThreadId(actor, b.requestId)
    const sharedResponse = await tool(parentId, 'create_thread', b)
    const shared = await ok(route(sharedId))

    assert.equal(shared.workspace.workspaceId, parent.workspace.workspaceId)
    assert.equal(shared.workspace.path, parentPath)
    assert.equal(shared.parentSessionId, parentId)
    const stored = await db()
      .collection('agent_conversations')
      .findOne({ sessionId: sharedId, teamId, userId: user.id })

    assert.equal(stored!.delegation.ready, true)
    if (sharedResponse.isError) assert.equal(stored!.delegation.pendingPrompt, b.prompt)
    else {
      assert.equal(stored!.delegation.pendingPrompt, undefined)
      assert.equal(stored!.delegation.dispatchStatus, 'queued')
      assert.ok(stored!.delegation.dispatchAcceptedAt)
      const queue = await ok(route(sharedId) + '/queue')

      assert.equal(
        queue.messages.filter((message: { id: string }) => message.id === 'delegation-' + sharedId)
          .length,
        1,
        JSON.stringify(queue),
      )
      const stopped = await tool(parentId, 'stop_thread', { threadId: sharedId })

      assert.equal(stopped.isError, undefined, JSON.stringify(stopped))
      assert.equal(stopped.structuredContent.droppedQueuedMessages, 1)
      const duplicate = await tool(parentId, 'create_thread', b)

      assert.equal(duplicate.structuredContent.threadId, sharedId)
      assert.equal(
        (await ok(route(sharedId) + '/queue')).messages.length,
        0,
        'accepted cancellation cannot be replayed',
      )
    }
    if (!sharedResponse.isError) assert.equal(sharedResponse.structuredContent.status, 'queued')
    console.log(
      'Actual MCP tool: isolated and inherited child Task binding, stable retry, changed-mode/prompt refusal, independent Git files and durable first prompt. Delivery status:',
      sharedResponse.isError
        ? sharedResponse.content[0].text
        : sharedResponse.structuredContent.status,
    )
    await writeFile(
      resolve(root, 'delegation-ui-fixture.json'),
      JSON.stringify({ parentId, isolatedId, sharedId, projectId: project.id, parentPath }),
    )
  } finally {
    await lease.release()
  }
  // A known failed setup retains the child and full private prompt. Stop
  // must prevent recovery or a same-ID retry from launching this old work.
  const projectPath = '/agent/projects/' + project.id
  const before = await ok(projectPath)
  const failedConfig = await ok(
    projectPath,
    {
      expectedRevision: before.revision,
      settings: {
        actions: [
          { id: 'fixture-fail', name: 'Fixture fail setup', command: 'exit 7', runOnSetup: true },
        ],
      },
    },
    'PATCH',
  )
  const failedArgs = args('isolated', randomUUID())
  const failedId = delegationThreadId(actor, failedArgs.requestId)
  const failed = await tool(parentId, 'create_thread', failedArgs)

  assert.equal(failed.isError, true)
  const failedChild = await ok(route(failedId))

  assert.equal(failedChild.workspace.state, 'failed')
  assert.equal(
    failedChild.delegation.pendingPrompt,
    undefined,
    'private receipt prompt cannot be exposed',
  )
  const privateRecord = await db()
    .collection('agent_conversations')
    .findOne({ sessionId: failedId, teamId, userId: user.id })

  assert.equal(privateRecord!.delegation.pendingPrompt, failedArgs.prompt)
  const stopped = await tool(parentId, 'stop_thread', { threadId: failedId })

  assert.equal(stopped.isError, undefined, JSON.stringify(stopped))
  const cancelled = await db()
    .collection('agent_conversations')
    .findOne({ sessionId: failedId, teamId, userId: user.id })

  assert.ok(cancelled!.delegation.cancelledAt)
  assert.equal(cancelled!.delegation.pendingPrompt, undefined)
  assert.equal((await tool(parentId, 'create_thread', failedArgs)).isError, true)
  assert.equal((await ok(route(failedId) + '/queue')).messages.length, 0)
  await ok(
    projectPath,
    { expectedRevision: failedConfig.revision, settings: { actions: [] } },
    'PATCH',
  )
  console.log(
    'Failed delegated setup preserved the private prompt and Task, then explicit Stop prevented same-ID redispatch.',
  )
  assert.equal(git(source, 'branch', '--show-current'), 'main')
  assert.equal(await readFile(resolve(source, 'file.txt'), 'utf8'), 'root\n')
  const chief = await ok(
    '/agent/bots',
    {
      teamId,
      title: 'Delegation E2E Chief ' + project.id.slice(-6),
      runtimeId,
      agentRuntime: 'codex',
      isChiefOfStaff: true,
    },
    'POST',
    201,
  )
  const worker = await ok(
    '/agent/bots',
    {
      teamId,
      title: 'Delegation E2E Specialist ' + project.id.slice(-6),
      runtimeId,
      agentRuntime: 'codex',
    },
    'POST',
    201,
  )
  const chiefId = chief.sessionId,
    workerId = worker.sessionId
  const listed = await tool(chiefId, 'list_bot_projects', { workerBotId: workerId })

  assert.ok(
    listed.structuredContent.projects.some(
      (p: { projectId: string }) => p.projectId === project.id,
    ),
    JSON.stringify(listed),
  )
  const requestId = randomUUID()
  const assignment = {
    workerBotId: workerId,
    requestId,
    instruction: 'Review local fixture',
    completionCriteria: ['Read fixture'],
    workspace: { mode: 'project', projectId: project.id, selection: { mode: 'worktree' } },
  }
  const assigned = await tool(chiefId, 'assign_bot_task', assignment)

  assert.equal(assigned.isError, undefined, JSON.stringify(assigned))
  const record = assigned.structuredContent

  assert.ok(record.taskSessionId)
  const task = await ok(route(record.taskSessionId))

  assert.equal(task.parentSessionId, workerId)
  assert.equal(task.workspace.projectId, project.id)
  assert.equal(task.workspace.state, 'ready')
  const specialist = await ok(route(workerId))

  assert.ok(specialist.avatar)
  assert.equal(specialist.workspace, undefined)
  assert.equal(specialist.parentSessionId, undefined)
  const retry = await tool(chiefId, 'assign_bot_task', assignment)

  assert.equal(retry.structuredContent.taskSessionId, record.taskSessionId)
  assert.equal(
    (
      await tool(chiefId, 'assign_bot_task', {
        ...assignment,
        workspace: { ...assignment.workspace, selection: { mode: 'root' } },
      })
    ).isError,
    true,
  )
  const report = {
    assignmentId: record.assignmentId,
    reportId: 'report-1',
    status: 'ready',
    summary: 'Fixture reviewed',
  }

  assert.equal((await tool(workerId, 'report_assignment', report)).isError, true)
  assert.equal((await tool(record.taskSessionId, 'report_assignment', report)).isError, true)
  console.log(
    'Actual MCP assignment: explicit Project discovery, distinct Task under specialist Bot, unchanged Bot identity and workspace, stable retry and forged/pre-delivery report refusal. Delivery:',
    record.status,
  )
  const file = JSON.parse(await readFile(resolve(root, 'delegation-ui-fixture.json'), 'utf8'))

  await writeFile(
    resolve(root, 'delegation-ui-fixture.json'),
    JSON.stringify({ ...file, chiefId, workerId, assignmentTaskId: record.taskSessionId }),
  )
} finally {
  await closeDb()
}
