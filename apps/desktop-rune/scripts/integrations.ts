// Run with Bun --no-env-file. Only --live reads the local project key and starts
// an unclaimed Link for an existing configuration. Never open the link.
import { copyFile, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { writePrivate } from '../../desktop/scripts/profile'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { project } from './composio-project'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'

const live = process.argv[2] === '--live'
if (process.argv[2] && !live) throw Error('Only --live is supported')
const cwd = join(import.meta.dir, '..')
const args = ['cargo', 'test', '--locked', '--offline', '-j', '3', 'integrations_flow']
const env = { ...process.env }
delete env.NGERTIIN_COMPOSIO_API_KEY
delete env.COMPOSIO_API_KEY
const build = Bun.spawn([...args, '--no-run'], { cwd, env, stderr: 'inherit' })
if (await build.exited) throw Error('Build the Rune probes first')

const children: Bun.Subprocess[] = []
const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
let cloud: Awaited<ReturnType<typeof cloudFixture>> | undefined
try {
  const fixture = await backend(
    root,
    children,
    undefined,
    undefined,
    live ? await project() : 'synthetic',
  )
  if (!live) cloud = await cloudFixture()
  const test = Bun.spawn([...args, '--', '--ignored', '--nocapture'], {
    cwd,
    env: {
      ...env,
      NGERTIIN_RUNE_FIXTURE: root,
      NGERTIIN_RUNE_INTEGRATIONS: live ? 'live' : 'synthetic',
    },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  children.push(test)
  const stderr = new Response(test.stderr).text()
  let verified = false
  for await (const line of lines(test.stdout)) {
    const prompt = line.match(/inbox ((?:owner|guest)@example\.test)$/)
    if (prompt) test.stdin.write((await fixture.readCode(prompt[1]!)) + '\n')
    const dispatch = line.match(/^messaging (granted|revoked) ([a-f0-9-]{36}) ([a-f0-9]{24})$/)
    if (dispatch && !live) {
      const [, step, sessionId, connection] = dispatch
      await fixture.testTunnel({ step, sessionId, connection })
      test.stdin.write('ok\n')
    }
    if (line === 'verified') verified = true
    if (/^Verified [a-zA-Z0-9 ,.-]+$/.test(line)) console.log(line)
  }
  test.stdin.end()
  const status = await test.exited
  if (status || !verified) {
    const errors = await stderr
    const reason = errors.split('\n').find((line) => /^Error: [a-zA-Z0-9 _,.()\-]+$/.test(line))
    throw Error(reason ?? 'Integration probe failed')
  }
  console.log(live ? 'Live Composio probe passed' : 'Synthetic Composio probe passed')
} finally {
  cloud?.stop(true)
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}

async function* lines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of stream) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n')
    rest = parts.pop() ?? ''
    for (const line of parts) yield line.trim()
  }
}

// This second client has a different origin, no authenticated cookies and no upstream.
// Record the first start while returning a 503, then require the same key on replay.
async function cloudFixture() {
  const folder = join(root, 'ngertiin-parity-cloud')
  const profile = join(folder, 'Private account with spaces')
  await mkdir(folder, { mode: 0o700 })
  await mkdir(profile, { mode: 0o700 })
  await copyFile(join(root, 'ca.pem'), join(folder, 'ca.pem'))
  const id = crypto.randomUUID()
  const operation = crypto.randomUUID()
  const period = crypto.randomUUID()
  let phase = 0
  let startKey = ''
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { key: Bun.file(join(root, 'key.pem')), cert: Bun.file(join(root, 'server.pem')) },
    async fetch(req) {
      const url = new URL(req.url)
      const prefix = '/_workspace/teams/lab/cloud/'
      if (
        !url.pathname.startsWith(prefix) ||
        req.headers.get('x-ngertiin-client') !== 'workspace' ||
        req.headers.has('cookie')
      )
        return new Response(null, { status: 403 })
      const route = url.pathname.slice(prefix.length)
      if (req.method === 'GET' && route === 'summary') {
        return Response.json({
          revision: phase + 1,
          seat: 'active',
          meters: [{ unit: 'computer_seconds', spent: 90, available: 1800 }],
          period: { id: period },
          actions: { provision: true },
          computer:
            phase < 2 ? null : { id, generation: 3, canPause: phase === 2, canResume: phase === 3 },
          operations:
            phase === 4
              ? [{ id: operation, source: 'manual', canCancel: true, state: 'preparing' }]
              : [],
        })
      }
      if (
        req.method === 'GET' &&
        route === 'activity' &&
        url.searchParams.get('periodId') === period
      )
        return Response.json({ entries: [{ source: 'computer', state: 'settled', charged: 90 }] })
      const key = req.headers.get('idempotency-key')
      if (req.method !== 'POST' || !key || !/^[a-f0-9-]{36}$/.test(key))
        return new Response(null, { status: 400 })
      const payload: unknown = await req.json()
      if (!payload || typeof payload !== 'object' || Array.isArray(payload))
        return new Response(null, { status: 400 })
      const body = payload as Record<string, unknown>
      if (route === 'starts' && body.source === 'manual' && body.revision === 1 && phase === 0) {
        startKey = key
        phase++
        return new Response(null, { status: 503 })
      }
      const match =
        (phase === 1 && route === 'starts' && key === startKey && body.revision === 1) ||
        (phase === 2 &&
          route === `computers/${id}/pause` &&
          body.generation === 3 &&
          body.confirm === true) ||
        (phase === 3 &&
          route === 'starts' &&
          body.generation === 3 &&
          body.revision === 4 &&
          body.allocationId === id) ||
        (phase === 4 && route === `operations/${operation}/cancel` && !Object.keys(body).length)
      if (!match || (phase > 1 && key === startKey)) return new Response(null, { status: 409 })
      phase++
      return Response.json({ id: operation, revision: phase + 1 }, { status: 202 })
    },
  })
  writePrivate(join(profile, 'profile.json'), {
    version: 2,
    managerId: crypto.randomUUID(),
    serverOrigin: 'https://127.0.0.1:' + server.port,
    serverCertificate: join(folder, 'ca.pem'),
    projectRoot: profile,
    uiPort: 4321,
  })
  return server
}
