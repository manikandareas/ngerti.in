// Local Linux exercise only. Caller owns the private directory, test database,
// loopback gateway and object store. Never accept a box or live model key here.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import { Hono } from 'hono'

import { config } from '@/config'
import { defaultProviderAccessDeps, defaultProviderUsageStore } from '@/lib/agent/providers'
import { isolated, simulatedFleet } from '@/lib/cloud-compute/fixture.test-support'
import { machineHost } from '@/lib/cloud-compute/host'
import { errorHandler } from '@/lib/errors'
import { createInternalLlmProxyRoutes } from '@/routes/internal-llm-proxy'

import type { ReportModel } from './cloud-pilot-model'

export const origin = 'http://127.0.0.1:18567'
export const uploads = 'http://localhost:18567'

export async function checkEdge() {
  const path = '/internal/llm-proxy/managed/custom-openai/chat/completions'
  const skills = '/internal/claude-code-runtime-skills/0123456789abcdef01234567'
  const routes = [
    [origin + path, 'POST', 401],
    [origin + path, 'GET', 404],
    [origin + skills, 'GET', 401],
    [`${origin}/internal/llm-proxy/custom-openai/chat/completions`, 'POST', 404],
    [uploads + path, 'POST', 404],
    [`${origin}/admin/session`, 'GET', 404],
    [`${origin}/internal/.well-known/jwks.json`, 'GET', 404],
  ] as const

  for (const [url, method, status] of routes) {
    const result = await fetch(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })

    assert.equal(result.status, status, `${method} ${url}`)
    await result.body?.cancel()
  }
}

function denied(): never {
  throw new Error('Only the synthetic transport may be used')
}

function settings() {
  const {
    PILOT_HOME: home,
    PILOT_BUNDLE: bundle,
    PILOT_CONTAINER: name,
    PILOT_IMAGE: image,
  } = process.env

  assert(isolated && process.env.NODE_ENV === 'test' && !config.cloud.computer)
  assert.equal(config.mongoUri.startsWith('mongodb://127.0.0.1:'), true)
  assert.match(config.mongoDb, /^ngertiin_cloud_test_[0-9a-f]+$/u)
  assert.equal(config.auth.publicBaseUrl, origin)
  assert.equal(config.fileTransfer.s3.publicEndpoint, uploads)
  assert(home && bundle && name && image)
  assert.match(image, /^node:22-bookworm@sha256:[a-f0-9]{64}$/u)
  assert.match(name, /^ngertiin-cloud-pilot-[a-f0-9]{16}$/u)
  const version = readFileSync(`${bundle}/runtime-version`, 'utf8').trim()
  const state = `${home}/data/.local/share/ngertiin/agent`

  mkdirSync(state, { recursive: true, mode: 0o700 })
  writeFileSync(`${state}/auto-update.json`, '{"enabled":false}', { flag: 'wx' })

  return { name, image, bundle, home, version }
}

// Read only the current container's high-water mark before asking it to stop.
// A missing cgroup v2 counter is unknown, never a zero-byte measurement.
async function peakBytes(name: string) {
  const probe = Bun.spawn(['docker', 'exec', name, 'cat', '/sys/fs/cgroup/memory.peak'], {
    stdout: 'pipe',
    stderr: 'ignore',
    timeout: 5000,
  })
  const [status, output] = await Promise.all([probe.exited, new Response(probe.stdout).text()])
  const bytes = Number(output.trim())

  return status === 0 && Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null
}

function linuxHost(input: ReturnType<typeof settings>) {
  const { home, bundle, name, version, image } = input
  let running: Pick<Bun.Subprocess, 'exited' | 'exitCode' | 'kill'> | undefined
  const stop = async () => {
    const stopping = running

    if (!stopping) return
    // A timed-out launch can leave a client waiting before the container exists.
    // Bound that wait so verify.sh can always run its named-container cleanup.
    const timeout = setTimeout(() => stopping.kill('SIGKILL'), 20_000)

    try {
      const status = await Bun.spawn(['docker', 'stop', '--timeout', '4', name], {
        stdout: 'ignore',
        stderr: 'ignore',
        timeout: 15_000,
      }).exited

      if (status !== 0 && stopping.exitCode === null) stopping.kill()
      await stopping.exited
      assert.equal(status, 0, 'Could not confirm the Linux pilot host stopped')
    } finally {
      clearTimeout(timeout)
      if (running === stopping) running = undefined
    }
  }

  const computer = machineHost(
    {
      async exec(_id, _key, command, env) {
        assert.equal(command, 'exec /opt/ngertiin/bin/activate-computer')
        assert(env?.NGERTIIN_JOIN_TOKEN)
        assert.equal(env.NGERTIIN_API_URL, origin)
        assert.equal(env.NGERTIIN_RUNTIME_VERSION, version)
        assert(!running, 'Overlapping host generations')
        const host = Bun.spawn(
          [
            'docker',
            'run',
            '--pull=never',
            '-i',
            '--rm',
            '--network=host',
            '--cgroupns=private',
            '--name',
            name,
            '--cap-drop=ALL',
            '--security-opt=no-new-privileges',
            '--cpus=2',
            '--memory=1500m',
            '--pids-limit=256',
            '-v',
            `${bundle}:/opt/ngertiin:ro`,
            '-v',
            `${home}/data:/data:rw`,
            '--user',
            'node',
            '-w',
            '/data',
            '-e',
            'HOME=/data',
            '-e',
            'NGERTIIN_AGENT_HOME=/data/.local/share/ngertiin/agent',
            '-e',
            'NGERTIIN_LOCAL_RUNTIME_DIR=/opt/ngertiin/runtime',
            '-e',
            `NGERTIIN_API_URL=${origin}`,
            '-e',
            'PI_SKIP_VERSION_CHECK=1',
            '-e',
            'PATH=/opt/ngertiin/bin:/usr/local/bin:/usr/bin:/bin',
            image,
            '/opt/ngertiin/bin/ngertiin',
            'agent',
            '--join',
            '-',
          ],
          { stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' },
        )

        running = host
        host.stdin.write(`${env.NGERTIIN_JOIN_TOKEN}\n`)
        await host.stdin.end()

        return { exitCode: 0, stdout: '', stderr: '' }
      },
    },
    origin,
    version,
  )

  return { computer, stop }
}

export async function startLinuxPilot() {
  const input = settings()
  const { app, websocket } = await import('@/index-app')
  const { stop, computer } = linuxHost(input)
  const { fleet, actions } = simulatedFleet()
  let model: ReportModel | undefined
  let staleJoins = 0

  fleet.host = computer
  const managed = new Hono()
    .route(
      '/internal/llm-proxy',
      createInternalLlmProxyRoutes({
        access: defaultProviderAccessDeps,
        usage: defaultProviderUsageStore,
        decryptSecret: denied,
        fetchUpstream: denied,
        managedFixture: (body) => model?.respond(body) ?? denied(),
      }),
    )
    .onError(errorHandler)
  const server = Bun.serve({
    port: 18568,
    hostname: '127.0.0.1',
    websocket,
    idleTimeout: 120,
    async fetch(req, service) {
      const path = new URL(req.url).pathname

      if (path.startsWith('/internal/llm-proxy/')) return managed.fetch(req)
      const response = await app.fetch(req, { server: service })

      if (path.endsWith('/runtime-tunnel') && response?.status === 401) staleJoins++

      return response
    },
  })

  return {
    fleet,
    actions,
    stop,
    peakBytes: () => peakBytes(input.name),
    useModel: (active: ReportModel) => {
      model = active
    },
    staleJoins: () => staleJoins,
    close: async () => {
      try {
        await stop()
      } finally {
        await server.stop(true)
      }
    },
  }
}
