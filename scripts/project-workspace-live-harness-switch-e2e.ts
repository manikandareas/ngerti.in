import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const evidence = resolve('.dev/project-workspace-e2e')

assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
const token = (await readFile(resolve(evidence, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(evidence, 'team-id'), 'utf8')).trim()
const request = async (
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  expected = 200,
) => {
  const response = await fetch(
    'http://127.0.0.1:8342' + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId,
    {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(300000),
    },
  )
  const data = response.headers.get('content-type')?.includes('json')
    ? await response.json()
    : await response.text()

  assert.equal(response.status, expected, path + ': ' + JSON.stringify(data).slice(0, 1200))

  return data
}
const me = await request('/auth/me'),
  user = me.user ?? me

assert.equal(user.email, 'project-e2e@example.test')
const deviceId = 'project-e2e-codex-mac'
const secondProvider = process.env.PROJECT_E2E_SECOND_PROVIDER ?? 'opencode'

assert.ok(secondProvider === 'opencode' || secondProvider === 'pi')
const secondModel =
  process.env.PROJECT_E2E_SECOND_MODEL ??
  (secondProvider === 'pi' ? 'commandcode/claude-haiku-4-5-20251001' : 'opencode-go/glm-5.3')
const secondProof = secondProvider === 'pi' ? 'PI_SWITCH_PROOF' : 'OPENCODE_SWITCH_PROOF'
const codex = `local_${user.id}_${deviceId}_codex`,
  secondary = `local_${user.id}_${deviceId}_${secondProvider}`
const home = resolve(evidence, 'real-codex-mac/host-home')
const root = resolve(home, 'repos/live-github-20261203')
const remote = 'git@github.com:manikandareas/ngertiin-project-e2e-20261203.git'
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trimEnd()

assert.equal(git(root, 'remote', 'get-url', 'origin'), remote)
assert.equal(git(root, 'status', '--porcelain'), '')
const sourceHead = git(root, 'rev-parse', 'HEAD')
const priorFixture =
  process.argv[2] === '--new-task'
    ? JSON.parse(await readFile(resolve(evidence, 'live-harness-switch-id.json'), 'utf8'))
    : undefined
const project = priorFixture
  ? await request('/agent/projects/' + priorFixture.projectId)
  : await request(
      '/agent/projects',
      { deviceId, rootPath: root, name: 'Live GitHub acceptance' },
      'POST',
      201,
    )

assert.equal(project.rootPath, root)
if (!priorFixture)
  await request(
    '/agent/projects/' + project.id,
    {
      expectedRevision: project.revision,
      settings: { branchPrefix: 'ngertiin-e2e/', workspaceMode: 'worktree' },
    },
    'PATCH',
  )
const id = randomUUID(),
  route = '/agent/conversations/' + id,
  workspace = route + '/project-workspace'

await writeFile(
  resolve(evidence, 'live-harness-switch-id.json'),
  JSON.stringify({ id, projectId: project.id }),
)
const sleep = (ms: number) => Bun.sleep(ms)
const settle = async (streamId: string) => {
  for (let i = 0; i < 180; i++) {
    const run = (await request(workspace + '/runs')).find((r: any) => r.streamId === streamId)

    if (run?.state === 'ready') return run
    await sleep(500)
  }
  throw new Error('Project Run did not settle: ' + streamId)
}
const prompt = async (
  provider: string,
  runtimeId: string,
  text: string,
  expectedWord: string,
  first = false,
) => {
  const streamId = randomUUID(),
    messageId = randomUUID()
  const prior = first
    ? []
    : (await request(route)).messages.map(({ id, role, parts }: any) => ({ id, role, parts }))

  console.log('Actual harness turn:', provider, id, streamId)
  await request('/agent/chat', {
    id,
    streamId,
    teamId,
    runtimeId,
    agentRuntime: provider,
    ...(first
      ? {
          workspace: {
            kind: 'folder',
            projectId: project.id,
            path: root,
            selection: { mode: 'worktree' },
          },
          initialSessionConfig: { model: 'gpt-6.1-sol', effort: 'low', fast: 'off' },
        }
      : {}),
    messages: [...prior, { id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
  })
  const run = await settle(streamId),
    task = await request(route)
  const index = task.messages.findIndex((m: any) => m.id === messageId)

  assert.ok(index >= 0)
  const answer = task.messages
    .slice(index + 1)
    .filter((m: any) => m.role === 'assistant')
    .flatMap((m: any) => m.parts.filter((p: any) => p.type === 'text').map((p: any) => p.text))
    .join('')

  assert.ok(answer.includes(expectedWord), answer)
  const diff = await request(workspace + '/diff?mode=run&runId=' + run.id)

  return { task, run, diff }
}
const restriction =
  'Authorized disposable fixture. Work only inside the current working directory. No network, credentials, personal files, MCP, other agents, commits, or pushes.'
const first = await prompt(
  'codex',
  codex,
  restriction +
    ' Write only project-proof.txt containing exactly NGERTIIN-GITHUB-LIVE-E2E plus newline, then reply CODEX_SWITCH_PROOF.',
  'CODEX_SWITCH_PROOF',
  true,
)
const path = first.task.workspace.path

assert.ok(path.startsWith(home + '/.ngertiin/project-worktrees/'))
assert.equal(first.task.runtimeId, codex)
assert.deepEqual(
  first.diff.files.map((f: any) => f.path),
  ['project-proof.txt'],
)
assert.equal(
  await readFile(resolve(path, 'project-proof.txt'), 'utf8'),
  'NGERTIIN-GITHUB-LIVE-E2E\n',
)
if (process.argv.includes('--codex-only')) {
  console.log('Real Codex completed the standalone GitHub acceptance Task:', id, first.run.id)
  process.exit(0)
}
const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
const { liveAttachment } = await import('../apps/server/src/lib/agent/db/shared')

await connectDb()
try {
  const attachment = async () =>
    liveAttachment(
      (await db()
        .collection('agent_conversations')
        .findOne({ sessionId: id, teamId, userId: user.id })) as never,
    )
  const oldNative = (await attachment())?.openabSessionId

  assert.ok(oldNative)
  const moved = await request(route + '/runtime', { runtimeId: secondary })

  assert.equal(moved.agentRuntime, secondProvider)
  assert.equal(moved.workspace.workspaceId, first.task.workspace.workspaceId)
  assert.equal(moved.workspace.path, path)
  assert.equal(moved.workspace.projectId, project.id)
  const movedTask = await request(route)

  assert.deepEqual(
    movedTask.messages.map((m: any) => m.id),
    first.task.messages.map((m: any) => m.id),
  )
  const model = (await request(route + '/model-config')).options.find(
    (opt: any) => opt.kind === 'model',
  )

  assert.ok(model.options.some((opt: any) => opt.value === secondModel))
  await request(route + '/model-config', { configId: model.id, value: secondModel }, 'PATCH')
  const second = await prompt(
    secondProvider,
    secondary,
    restriction +
      ` Read project-proof.txt without changing it. Write only harness-proof.txt containing its exact content followed by a second line ${secondProof}. Reply ${secondProof}.`,
    secondProof,
  )

  assert.equal(second.task.runtimeId, secondary)
  assert.equal(second.task.workspace.workspaceId, first.task.workspace.workspaceId)
  assert.equal(second.task.workspace.path, path)
  assert.notEqual((await attachment())?.openabSessionId, oldNative)
  assert.ok((await attachment())?.openabSessionId)
  assert.equal(
    (await request(route + '/model-config')).options.find((opt: any) => opt.kind === 'model')
      ?.currentValue,
    secondModel,
  )
  assert.deepEqual(
    second.diff.files.map((f: any) => f.path),
    ['harness-proof.txt'],
  )
  assert.equal(
    await readFile(resolve(path, 'harness-proof.txt'), 'utf8'),
    `NGERTIIN-GITHUB-LIVE-E2E\n${secondProof}\n`,
  )
  assert.equal(
    await readFile(resolve(path, 'project-proof.txt'), 'utf8'),
    'NGERTIIN-GITHUB-LIVE-E2E\n',
  )
  const historical = await request(
    workspace + '/diff?mode=run&runId=' + first.run.id + '&path=project-proof.txt',
  )

  assert.ok(historical.patch.includes('+NGERTIIN-GITHUB-LIVE-E2E'))
  assert.equal(git(root, 'rev-parse', 'HEAD'), sourceHead)
  assert.equal(git(root, 'status', '--porcelain'), '')
  await writeFile(
    resolve(evidence, 'live-harness-switch-result.json'),
    JSON.stringify({
      id,
      project: project.id,
      path,
      codexRun: first.run.id,
      secondaryProvider: secondProvider,
      secondaryRun: second.run.id,
    }),
  )
  console.log(
    `Real Codex and ${secondProvider} ran in the same Project Task and checkout, with independent native sessions and historical Run patches.`,
    id,
  )
} finally {
  await closeDb()
}
