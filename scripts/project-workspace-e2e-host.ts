// A device fixture for the project E2E suite. It uses the real tunnel and real
// LocalExecStream, not a mocked filesystem or a provider session.
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { LocalAttachmentStream } from '../apps/web/host/main/local-runtime/attachment-stream'
import { LocalExecStream } from '../apps/web/host/main/local-runtime/exec-stream'
import { RuntimeTunnelClient } from '../apps/web/host/main/local-runtime/tunnel-client'

import type { SocketLike } from '../apps/web/host/main/local-runtime/tunnel-streams'

const origin = process.env.PROJECT_E2E_API
const tokenFile = process.env.PROJECT_E2E_TOKEN_FILE
const linuxFixture = process.env.PROJECT_E2E_LINUX_FIXTURE === '1' && process.platform === 'linux'
const fixtureOrigin = linuxFixture
  ? /^http:\/\/(?:127\.0\.0\.1|host\.docker\.internal):\d+$/
  : /^http:\/\/127\.0\.0\.1:\d+$/

if (!origin || !fixtureOrigin.test(origin) || !tokenFile)
  throw new Error('Project E2E requires an explicit fixture backend and test token file.')
const token = (await readFile(tokenFile, 'utf8')).trim()
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
const me = await fetch(`${origin}/auth/me`, { headers })
const profile = (await me.json()) as { email?: string; user?: { email?: string } }

if (!me.ok || (profile.email ?? profile.user?.email) !== 'project-e2e@example.test')
  throw new Error('Refusing to register a fixture host for a non-test account.')

const clients: RuntimeTunnelClient[] = []
// Dedicated fixture identities advertised for the runtime move UI only. No ACP
// transport or real provider billing is available, even though the test catalog
// can select these agents. Never use this mode for an actual user account.
const nativeFixture = process.env.PROJECT_E2E_NATIVE_FIXTURE === '1'
const native = nativeFixture
  ? await (
      await import('./project-workspace-e2e-native')
    ).createFixtureRuntime(process.env.PROJECT_E2E_NATIVE_ROOT)
  : undefined
const moveFixture = process.env.PROJECT_E2E_MOVE_FIXTURE === '1'
const terminalGateway = process.env.PROJECT_E2E_TERMINAL_GATEWAY
const terminalKeysFile = process.env.PROJECT_E2E_TERMINAL_KEYS_FILE

if (
  terminalGateway &&
  (!/^ws:\/\/127\.0\.0\.1:\d+\/acp$/.test(terminalGateway) || !terminalKeysFile)
)
  throw new Error('Terminal fixture must use a private loopback gateway.')
const terminalKeys = terminalGateway
  ? JSON.parse(await readFile(terminalKeysFile!, 'utf8'))
  : undefined
const realCodexConfig = process.env.PROJECT_E2E_REAL_CODEX_CONFIG
const realCodex = realCodexConfig ? JSON.parse(await readFile(realCodexConfig, 'utf8')) : undefined
const realOpenCodeConfig = process.env.PROJECT_E2E_REAL_OPENCODE_CONFIG
const realOpenCode = realOpenCodeConfig
  ? JSON.parse(await readFile(realOpenCodeConfig, 'utf8'))
  : undefined
const realPiConfig = process.env.PROJECT_E2E_REAL_PI_CONFIG
const realPi = realPiConfig ? JSON.parse(await readFile(realPiConfig, 'utf8')) : undefined
const attachmentJob = process.env.PROJECT_E2E_REAL_CODEX_ATTACHMENT_JOB

if (realCodex && !/^ws:\/\/127\.0\.0\.1:\d+\/acp$/.test(realCodex.gateway))
  throw new Error('Real Codex fixture must use a private loopback gateway.')
for (const secondary of [realOpenCode, realPi])
  if (secondary && (!realCodex || !/^ws:\/\/127\.0\.0\.1:\d+\/acp$/.test(secondary.gateway)))
    throw new Error(
      'A real secondary provider requires a private gateway on the real Codex fixture Computer.',
    )

const computers = realCodex
  ? linuxFixture
    ? [['project-e2e-codex-linux', 'Project Codex Linux E2E']]
    : [['project-e2e-codex-mac', 'Project Codex Mac E2E']]
  : terminalGateway
    ? [['project-e2e-terminal', 'Project Terminal E2E']]
    : linuxFixture
      ? [['project-e2e-linux', 'Project Linux E2E']]
      : nativeFixture
        ? [['project-e2e-native', 'Project Native Protocol E2E']]
        : moveFixture
          ? [
              ['project-e2e-move-one', 'Project Move E2E One'],
              ['project-e2e-move-two', 'Project Move E2E Two'],
            ]
          : [
              ['project-e2e-mac', 'Project E2E Mac'],
              ['project-e2e-second', 'Project E2E Second'],
            ]
const fixtureAgent = {
  cli: { installed: true, loggedIn: true },
  models: {
    models: [{ id: 'fixture-model', name: 'Fixture model' }],
    defaultModel: 'fixture-model',
    controls: {},
  },
}

for (const [deviceId, label] of computers) {
  const response = await fetch(`${origin}/agent/devices`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ deviceId, label, platform: process.platform, allowLocalExec: true }),
  })

  if (!response.ok) throw new Error(`Device registration failed: ${response.status}`)
  const client = new RuntimeTunnelClient({
    connectBackend: () =>
      new WebSocket(`${origin.replace('http:', 'ws:')}/agent/devices/${deviceId}/runtime-tunnel`, {
        headers,
      }) as unknown as SocketLike,
    connectRuntime: (purpose, provider) => {
      const real = { codex: realCodex, opencode: realOpenCode, pi: realPi }[
        provider as 'codex' | 'opencode' | 'pi'
      ]

      return real
        ? (new WebSocket(real.gateway, [
            `openab.bearer.${purpose === 'control' ? real.control : real.auth}`,
            'acp.v1',
          ]) as unknown as SocketLike)
        : terminalGateway
          ? purpose === 'control'
            ? (new WebSocket(terminalGateway, [
                `openab.bearer.${terminalKeys.control}`,
                'acp.v1',
              ]) as unknown as SocketLike)
            : null
          : (native?.connect() ?? null)
    },
    connectExec: () => new LocalExecStream(),
    ...(realCodexConfig && attachmentJob
      ? {
          connectAttachments: () =>
            new LocalAttachmentStream(
              resolve(dirname(realCodexConfig), 'workspace'),
              attachmentJob,
            ),
        }
      : {}),
    status: () => ({
      agents: realCodex
        ? {
            codex: { cli: { installed: true, loggedIn: true }, models: realCodex.catalog },
            ...(realOpenCode
              ? {
                  opencode: {
                    cli: { installed: true, loggedIn: true },
                    models: realOpenCode.catalog,
                  },
                }
              : {}),
            ...(realPi
              ? { pi: { cli: { installed: true, loggedIn: true }, models: realPi.catalog } }
              : {}),
          }
        : nativeFixture || terminalGateway
          ? { 'claude-code': fixtureAgent }
          : moveFixture || linuxFixture
            ? { codex: fixtureAgent, 'claude-code': fixtureAgent }
            : {},
    }),
    onChange: (online) => console.log(`${deviceId}: ${online ? 'online' : 'offline'}`),
  })

  clients.push(client)
  client.start()
}
const stop = () => {
  native?.stop()
  clients.forEach((client) => client.stop())
  process.exit(0)
}

process.on('SIGTERM', stop)
process.on('SIGINT', stop)
