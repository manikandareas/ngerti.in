// Real Codex child, portable side chat and Bot Assignment through existing E2E account.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve('.dev/project-workspace-e2e')
const info = JSON.parse(await readFile(resolve(root, 'live-codex-mac-fixture.json'), 'utf8'))
const token = (await readFile(resolve(root, 'token'), 'utf8')).trim(),
  teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const api = 'http://127.0.0.1:8342'
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const response = await fetch(api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(300000),
  })

  return {
    status: response.status,
    data: response.headers.get('content-type')?.includes('json')
      ? await response.json()
      : await response.text(),
  }
}
const ok = async (path: string, body?: unknown, method?: string, expected = 200) => {
  const x = await request(path, body, method)

  assert.equal(x.status, expected, JSON.stringify(x.data).slice(0, 1500))

  return x.data
}
const account = await ok('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const parentId = info.otherId,
  route = (id: string) => '/agent/conversations/' + id,
  w = (id: string) => route(id) + '/project-workspace'
const parent = await ok(route(parentId)),
  runtimeId = parent.runtimeId

assert.equal(runtimeId, `local_${user.id}_project-e2e-codex-mac_codex`)
assert.ok(
  parent.workspace.path.startsWith(
    resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/',
  ),
)
const eventual = async (fn: () => Promise<any>, predicate: (v: any) => boolean, limit = 180000) => {
  let value
  const deadline = Date.now() + limit

  do {
    value = await fn()
    if (predicate(value)) return value
    await Bun.sleep(500)
  } while (Date.now() < deadline)
  throw new Error('Timed out: ' + JSON.stringify(value).slice(0, 1600))
}
const ask = async (id: string, text: string, expected: string, history: any[] = []) => {
  const streamId = randomUUID(),
    messageId = randomUUID()

  console.log('Actual provider prompt dispatched:', id, streamId)
  const result = await request('/agent/chat', {
    id,
    streamId,
    teamId,
    runtimeId,
    agentRuntime: 'codex',
    messages: [...history, { id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
  })

  assert.equal(result.status, 200, JSON.stringify(result.data).slice(-1000))
  const answer = await eventual(
    async () => {
      const detail = await ok(route(id))
      const index = detail.messages.findIndex((m: any) => m.id === messageId)

      return index < 0
        ? ''
        : detail.messages
            .slice(index + 1)
            .filter((m: any) => m.role === 'assistant')
            .flatMap((m: any) =>
              m.parts.filter((p: any) => p.type === 'text').map((p: any) => p.text),
            )
            .join('')
    },
    (value) => value.includes(expected),
    30000,
  )

  return { streamId, id, result: answer, messageId }
}
const tool = async (sessionId: string, name: string, args: Record<string, unknown>) => {
  const result = await ok('/agent-sessions/' + sessionId + '/teams/' + teamId + '/mcp-tools', {
    jsonrpc: '2.0',
    id: randomUUID(),
    method: 'tools/call',
    params: { name, arguments: { label: 'Live Project E2E', ...args } },
  })

  assert.equal(result.error, undefined, JSON.stringify(result.error))
  assert.equal(result.result?.isError, undefined, JSON.stringify(result.result).slice(0, 1200))

  return result.result.structuredContent
}
const completed = async (id: string, filename: string, content: string) => {
  const task = await eventual(
    async () => {
      const t = await request(route(id))

      return t.status === 200 ? t.data : null
    },
    (t) =>
      t?.workspace?.state === 'ready' &&
      t.runtimeState?.state === 'idle' &&
      t.messages?.some(
        (m: any) =>
          m.role === 'assistant' &&
          m.parts?.some((p: any) => p.type === 'text' && p.text?.includes(content)),
      ),
  )

  assert.equal(task.workspace.projectId, parent.workspace.projectId)
  assert.notEqual(task.workspace.path, parent.workspace.path)
  assert.equal(await readFile(resolve(task.workspace.path, filename), 'utf8'), content + '\n')
  const runs = await eventual(
    () => ok(w(id) + '/runs'),
    (rows) => rows.some((r: any) => r.state === 'ready'),
  )
  const run = runs.find((r: any) => r.state === 'ready'),
    diff = await ok(w(id) + '/diff?mode=run&runId=' + run.id)

  assert.ok(
    diff.files.some((f: any) => f.path === filename),
    JSON.stringify(diff.files),
  )

  return { task, run }
}
const parentBefore = parent.messages.map((m: any) => m.id)
const resumeChild = process.argv[2]
const requestId = randomUUID(),
  digest = createHash('sha256')
    .update(JSON.stringify([user.id, teamId, parentId, requestId]))
    .digest('hex')
const childId =
  resumeChild ??
  `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`
const childPrompt =
  'Authorized disposable checkout. Write only child-live.txt containing DELEGATED_CODEX_DONE plus newline. Do not read parent directories, credentials, use network or other tools. Reply DELEGATED_CODEX_DONE once written.'

if (!resumeChild)
  await ask(
    parentId,
    'Authorized multi-agent E2E: use the available Ngertiin create_thread MCP tool exactly once with title "Live isolated child", requestId "' +
      requestId +
      '", workspaceMode "isolated", and prompt ' +
      JSON.stringify(childPrompt) +
      '. Do not write any file yourself or use other agents/tools. After the tool accepts, reply DELEGATION_SENT.',
    'DELEGATION_SENT',
  )
const child = await completed(childId, 'child-live.txt', 'DELEGATED_CODEX_DONE')

assert.equal(child.task.parentSessionId, parentId)
assert.equal(
  await readFile(resolve(parent.workspace.path, 'child-live.txt'), 'utf8').catch(() => null),
  null,
)
console.log(
  'Actual Codex invoked Ngertiin create_thread; child completed its own isolated checkout and Run.',
)
const beforeSide = await ok(route(parentId))
const side = await ok(w(parentId) + '/fork', {
  forkSessionId: randomUUID(),
  kind: 'side-chat',
  selection: { mode: 'worktree' },
})
const sideBefore = await ok(route(side.sessionId))

assert.equal(sideBefore.projectFork.sourceSessionId, parentId)
assert.equal(sideBefore.projectFork.context, 'portable')
const sideTurn = await ask(
  side.sessionId,
  'Authorized disposable side chat test. Write side-live.txt with SIDE_CODEX_DONE plus newline, no other files or external tools. Reply SIDE_CODEX_DONE.',
  'SIDE_CODEX_DONE',
  sideBefore.messages.map(({ id, role, parts }: any) => ({ id, role, parts })),
)

assert.ok(String(sideTurn.result).includes('SIDE_CODEX_DONE'))
const sideDone = await completed(side.sessionId, 'side-live.txt', 'SIDE_CODEX_DONE')

assert.equal(
  await readFile(resolve(parent.workspace.path, 'side-live.txt'), 'utf8').catch(() => null),
  null,
)
assert.deepEqual(
  (await ok(route(parentId))).messages.map((m: any) => m.id),
  beforeSide.messages.map((m: any) => m.id),
)
assert.ok(parentBefore.every((id: string) => beforeSide.messages.some((m: any) => m.id === id)))
console.log('Live portable side chat completed with independent transcript and file diff.')
const chief = await ok(
  '/agent/bots',
  {
    teamId,
    title: 'Live E2E Chief ' + randomUUID().slice(0, 6),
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
    title: 'Live E2E Specialist ' + randomUUID().slice(0, 6),
    runtimeId,
    agentRuntime: 'codex',
  },
  'POST',
  201,
)

await tool(chief.sessionId, 'update_self', {
  instructions:
    'Disposable E2E only. On a report for the one requested assignment, acknowledge receipt once with CHIEF_CODEX_RECEIVED and do not create or dispatch further work.',
})
await tool(worker.sessionId, 'update_self', {
  instructions:
    'Disposable E2E only. Work solely on the explicitly assigned fixture; do not access personal files, network or other projects.',
})
for (const id of [chief.sessionId, worker.sessionId]) {
  const model = await ok(
    route(id) + '/model-config',
    { configId: 'model', value: 'gpt-6.1-sol' },
    'PATCH',
  )

  assert.equal(
    model.options.find((o: any) => o.kind === 'model')?.currentValue,
    'gpt-6.1-sol',
    JSON.stringify(model).slice(0, 1000),
  )
}
const assignment = await tool(chief.sessionId, 'assign_bot_task', {
  workerBotId: worker.sessionId,
  requestId: randomUUID(),
  instruction:
    'In your disposable workspace, write assignment-live.txt containing exactly ASSIGNMENT_CODEX_DONE plus newline. Then use report_assignment once with status ready, reportId live-assignment-review, summary ASSIGNMENT_CODEX_DONE and the assignmentId provided. Finally reply ASSIGNMENT_CODEX_DONE. No unrelated files or tools.',
  completionCriteria: ['File contains ASSIGNMENT_CODEX_DONE', 'Report the actual result once'],
  workspace: {
    mode: 'project',
    projectId: parent.workspace.projectId,
    selection: { mode: 'worktree' },
  },
})

assert.ok(assignment.taskSessionId)
const report = await eventual(
  async () => {
    const rows = await tool(chief.sessionId, 'list_bot_assignments', {
      workerBotId: worker.sessionId,
    })

    return rows.assignments.find((a: any) => a.assignmentId === assignment.assignmentId)
  },
  (a) => a?.report?.summary === 'ASSIGNMENT_CODEX_DONE' && a.status === 'ready',
)

assert.ok(report.dispatchedAt)
const specialist = await completed(
  assignment.taskSessionId,
  'assignment-live.txt',
  'ASSIGNMENT_CODEX_DONE',
)

assert.equal(specialist.task.parentSessionId, worker.sessionId)
assert.equal((await ok(route(worker.sessionId))).workspace, undefined)
const chiefDone = await eventual(
  () => ok(route(chief.sessionId)),
  (t) =>
    t.messages.some(
      (m: any) =>
        m.role === 'assistant' &&
        m.parts?.some((p: any) => p.text?.includes('CHIEF_CODEX_RECEIVED')),
    ),
)

assert.ok(chiefDone.messages.length)
await writeFile(
  resolve(root, 'live-codex-delegation-fixture.json'),
  JSON.stringify({
    parentId,
    childId,
    childRun: child.run.id,
    sideId: side.sessionId,
    sideRun: sideDone.run.id,
    chiefId: chief.sessionId,
    workerId: worker.sessionId,
    assignmentId: assignment.assignmentId,
    assignmentTaskId: assignment.taskSessionId,
    specialistRun: specialist.run.id,
  }),
)
console.log(
  'Real Codex specialist wrote the assigned file, reported its exact assignment through MCP, and the real coordinator received and acknowledged the report.',
)
