// `ngertiin agent`: local agents on Node beside the staged openab, without Electron.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { callJson, setTokenSource } from '../../agent/http.ts'
import { apiUrl } from '../../api-endpoint.ts'
import { dialBackend } from '../../backend-socket.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../client-version.ts'
import {
  defaultDeviceLabel,
  machineModel,
  parseDeviceIdentity,
  readMachineKey,
  stableDeviceId,
} from '../device-identity-core.ts'
import { readDeviceMetrics } from '../device-metrics.ts'

import { LOCAL_AGENT_PROVIDERS, probeAgentCli } from './agent-cli.ts'
import { readAgentUsage } from './agent-cli-usage.ts'
import { podOwnerAgentHome } from './agent-home.ts'
import { withE2eStagedUpdate } from './app-update-request.ts'
import { localFileConnectors } from './attachment-stream.ts'
import { cliAutoUpdate } from './cli-auto-update.ts'
import { cliBrowser } from './cli-browser.ts'
import { readCliCache, writeCliCache } from './cli-cache.ts'
import { findBrowser } from './cli-chromium.ts'
import { cliSessionToken, hostOwner, readCliConfig } from './cli-host-session.ts'
import { signInClaude } from './cli-sign-in.ts'
import { readBundle } from './config.ts'
import { LocalRuntimeController } from './controller.ts'
import { createCuaStreamFactory, forceStopAllCuaHosts } from './cua-stream.ts'
import {
  enableDesktopPool,
  desktopStatus,
  openDesktop,
  watchDesktops,
  withDesktopRequests,
} from './desktop-pool.ts'
import { deviceCredentialFor, exitRevoked, ownsMachine, tunnelUrlFor } from './device-credential.ts'
import { LocalExecStream } from './exec-stream.ts'
import { withHostProvider } from './host-provider.ts'
import { cliMacScreenHost, enableMacScreen, macScreenDeps } from './mac-screen.ts'
import { bundledModelProbe } from './model-probe.ts'
import { OpenabProcess } from './openab-process.ts'
import { LOCAL_AGENT_NAMES as NAMES } from './providers.ts'
import { RuntimeTunnelClient } from './tunnel-client.ts'
import { VncStream } from './vnc-stream.ts'

import type { DeviceIdentity } from '../device-identity-core.ts'
import type { AgentCliStatus } from './agent-cli.ts'
import type { Instances } from './app-update-request.ts'
import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

const bundleRoot = process.env.NGERTIIN_LOCAL_RUNTIME_DIR ?? path.dirname(process.argv[1] ?? '.')
const dataDir = process.env.NGERTIIN_AGENT_HOME ?? ''

if (!dataDir) {
  console.error('NGERTIIN_AGENT_HOME is not set; run this through `ngertiin agent`.')
  process.exit(1)
}

// Tauri supplies a device join token through a private pipe. A packaged host
// never picks up a login from the user's separate Ngertiin CLI.
const isDesktop = process.env.NGERTIIN_DESKTOP_RUNTIME === '1'
const desktop = isDesktop
  ? (JSON.parse(readFileSync(0, 'utf8')) as {
      userId: string
      joinToken: string | null
      parentPid: number
      mode?: 'bridge' | 'full_runtime'
      bridgeLocalFiles?: boolean
      controlUrl?: string
      controlToken?: string
    } | null)
  : null

if (
  isDesktop &&
  (!desktop ||
    typeof desktop.userId !== 'string' ||
    !/^[\w-]{1,128}$/u.test(desktop.userId) ||
    process.ppid !== desktop.parentPid)
)
  process.exit(1)
const bridgeMode =
  desktop?.mode === 'bridge' || process.env.NGERTIIN_DESKTOP_MODE === 'device_bridge'
const bridgeLocalFiles =
  desktop?.bridgeLocalFiles === true || process.env.NGERTIIN_BRIDGE_LOCAL_FILES === '1'
let activeCuaLeases = 0

function notifyDesktopCuaLease(active: boolean, info?: { session?: string; title?: string }): void {
  if (!desktop?.controlUrl || !desktop.controlToken) return
  void fetch(desktop.controlUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ngertiin-desktop': desktop.controlToken,
    },
    body: JSON.stringify({
      active,
      ...(info?.session ? { sessionId: info.session } : {}),
      ...(info?.title ? { title: info.title } : {}),
    }),
    signal: AbortSignal.timeout(2_000),
  }).catch(() => {})
}
function handleCuaLeaseChange(active: boolean, info?: { session: string; title?: string }): void {
  activeCuaLeases = Math.max(0, activeCuaLeases + (active ? 1 : -1))
  notifyDesktopCuaLease(activeCuaLeases > 0, info)
}
const connectCua =
  process.platform === 'darwin' ? createCuaStreamFactory(handleCuaLeaseChange) : undefined
let desktopClosed: () => void = () => process.exit(1)

if (desktop)
  setInterval(() => {
    if (process.ppid !== desktop.parentPid) desktopClosed()
  }, 1_000)

function deviceIdentity(): DeviceIdentity {
  const file = path.join(dataDir, 'device-identity.json')

  try {
    const saved = parseDeviceIdentity(readFileSync(file, 'utf8'))

    if (saved) return saved
  } catch {
    // None yet.
  }
  const key = readMachineKey()
  const identity = {
    deviceId: key ? stableDeviceId(key, 'cli') : randomUUID(),
    label: defaultDeviceLabel(),
    createdAt: new Date().toISOString(),
  }

  mkdirSync(dataDir, { recursive: true })
  writeFileSync(file, JSON.stringify(identity), { mode: 0o600 })

  return identity
}

const device = deviceIdentity()
const bundle = () => readBundle(bundleRoot)
const log = (message: string, data?: Record<string, unknown>) => {
  if (process.env.NGERTIIN_DEBUG) console.error(`[agent] ${message}`, data ?? '')
}
let lastSummary = ''
let stopping = false
let tunnel: RuntimeTunnelClient | undefined

// From `ngertiin agent` (the keychain trusts the CLI, not node); kept from the agents.
const launchToken = process.env.NGERTIIN_SESSION_TOKEN || null

delete process.env.NGERTIIN_SESSION_TOKEN

const launch = {
  token: launchToken,
  keychainAccount: desktop ? undefined : readCliConfig()?.keychainAccount,
}
const currentToken = () => (desktop ? null : cliSessionToken(readCliConfig(), launch))

// API calls go out with the session, read as above.
setTokenSource(() => Promise.resolve(currentToken()))

// e2e stands a fake Mac screen host in here (scripts/e2e/fake-mac-screen-host.mjs), on any computer.
const e2eMacScreenHost = process.env.NGERTIIN_E2E_MAC_SCREEN_HOST
// A Linux Box with Xvnc gives every session its own desktop (see desktop-session.mjs).
const desktopPool = e2eMacScreenHost ? null : enableDesktopPool(bundleRoot, dataDir)
const desktopWrapper = path.join(bundleRoot, 'desktop-session.mjs')

if (desktopPool) console.log('Each session gets its own desktop on this computer.')
if (!bridgeMode && !bundle()) {
  console.error(`No local runtime bundle at ${bundleRoot}.`)
  process.exit(1)
}
const deviceCredential = await deviceCredentialFor({
  dataDir,
  apiUrl: apiUrl(),
  label: device.label,
  joinToken: desktop
    ? (desktop.joinToken ?? undefined)
    : process.env.NGERTIIN_JOIN_TOKEN?.trim() || undefined,
  expectedUserId: desktop?.userId,
  headers: { [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE },
})

if (desktop && !deviceCredential) {
  console.error('The local runtime needs a device credential.')
  process.exit(1)
}
const deviceId = deviceCredential?.deviceId ?? device.deviceId
// Signed out or signed in again since (the token changed): the agents stop.
const signedIn = deviceCredential ? null : currentToken()
const resolved = deviceCredential
  ? { userId: deviceCredential.userId }
  : hostOwner(
      signedIn ? await callJson<{ id?: string }>('GET', '/auth/me').catch(() => null) : null,
    )

if ('error' in resolved) {
  console.error(resolved.error)
  process.exit(1)
}
const owner = resolved.userId

// Immediate local Panic / Emergency Stop from Tauri (⌘⇧. or tray menu): kills CUA immediately
// and notifies the backend / VPS run with an explicit `user_local_stop` frame.
process.on('SIGUSR1', () => {
  forceStopAllCuaHosts()
  activeCuaLeases = 0
  tunnel?.sendUserLocalStop('Stopped by user via local Panic Stop (⌘⇧.)')
  notifyDesktopCuaLease(false)
})

if (bridgeMode) {
  // Lightweight Device Bridge mode: opens a single capability-scoped reverse tunnel with zero
  // local AI harnesses, zero OpenAB daemons, and zero local provider credentials.
  if (!deviceCredential) {
    await callJson('PUT', '/agent/devices', {
      deviceId: device.deviceId,
      label: device.label,
      platform: process.platform,
      model: await machineModel(),
      mode: 'bridge',
      allowLocalExec: false,
    }).catch(() => {})
  }
  const stopBridge = (message = 'Stopping the Device Bridge…'): void => {
    if (stopping) process.exit(130)
    stopping = true
    console.log(message)
    forceStopAllCuaHosts()
    notifyDesktopCuaLease(false)
    tunnel?.stop()
    process.exit(0)
  }

  if (desktop) {
    if (process.ppid !== desktop.parentPid) process.exit(1)
    desktopClosed = () => {
      if (!stopping) stopBridge('The desktop app closed.')
    }
  } else if (!deviceCredential) {
    setInterval(() => {
      const fresh = currentToken()

      if (!stopping && fresh !== signedIn) stopBridge('Signed out of Ngertiin; stopping Device Bridge.')
    }, 2_000)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => stopBridge())

  tunnel = new RuntimeTunnelClient({
    mode: 'bridge',
    connectBackend: (reclaim) => {
      const fresh = deviceCredential?.credential ?? currentToken()

      if (!fresh || (!deviceCredential && fresh !== signedIn)) throw new Error('Signed out')

      const headers = {
        authorization: `Bearer ${fresh}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      }

      return dialBackend(tunnelUrlFor(apiUrl(), deviceId, reclaim), headers)
    },
    onRevoked: () => {
      forceStopAllCuaHosts()
      tunnel?.stop()
      exitRevoked()
    },
    connectRuntime: () => null,
    ...(connectCua ? { connectCua } : {}),
    ...cliBrowser(dataDir, findBrowser()),
    ...(bridgeLocalFiles
      ? localFileConnectors(
          () => ({
            online: true,
            connection: 'online',
            userId: owner,
            deviceId,
            agents: {} as never,
            workspace: null,
          }),
          bundleRoot,
        )
      : {}),
    status: () => ({
      mode: 'bridge',
      harnessHost: false,
      agents: {},
      backendUrl: apiUrl(),
    }),
    onChange: (_connected, superseded) => {
      if (superseded) stopBridge('Another Ngertiin app on this computer took over the Device Bridge.')
    },
  })
  console.log(`Running Ngertiin Device Bridge as "${device.label}" (no local AI harnesses).`)
  tunnel.start()
  // Keep alive until stopped by signal, parent exit, or revocation.
  await new Promise<never>(() => {})
}

const prepareAgentHome = podOwnerAgentHome(owner, dataDir)
const deps: ConstructorParameters<typeof LocalRuntimeController>[0] = {
  bundle,
  ownsMachine: ownsMachine(deviceCredential),
  dataDir: () => dataDir,
  nodeExecPath: process.execPath,
  backendUrl: apiUrl(),
  userEnv: () => Promise.resolve(process.env),
  probeCli: probeAgentCli,
  readUsage: readAgentUsage,
  readCliCache: (userId) => readCliCache(dataDir, userId),
  writeCliCache: (userId, cli) => writeCliCache(dataDir, userId, cli),
  onChange: report,
  prepareAgentHome,
  registerDevice: async () => {
    if (deviceCredential) return
    await callJson('PUT', '/agent/devices', {
      deviceId: device.deviceId,
      label: device.label,
      platform: process.platform,
      model: await machineModel(),
      allowLocalExec: true,
    })
  },
  createProcess: () => new OpenabProcess({ ownsMachine: ownsMachine(deviceCredential) }),
  probeModels: bundledModelProbe(bundle),
  createTunnel: withE2eStagedUpdate(stop, (runtime, runtimeStatus, onChange, runtimeInstances) => {
    const [status, instances] = autoUpdate.wrap(runtimeStatus, runtimeInstances)

    tunnel = new RuntimeTunnelClient({
      instances,
      activity: autoUpdate.activity,
      sampleMetrics: readDeviceMetrics,
      connectBackend: (reclaim) => {
        const fresh = deviceCredential?.credential ?? currentToken()

        if (!fresh || (!deviceCredential && fresh !== signedIn)) throw new Error('Signed out')

        const headers = {
          authorization: `Bearer ${fresh}`,
          [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        }

        return dialBackend(tunnelUrlFor(apiUrl(), deviceId, reclaim), headers)
      },
      onRevoked: () => {
        void controller.shutdown().then(exitRevoked)
      },
      ...localFileConnectors(() => controller.state(), bundleRoot),
      connectExec: () => new LocalExecStream(),
      ...(connectCua ? { connectCua } : {}),
      ...cliBrowser(dataDir, findBrowser()),
      connectRuntime: (purpose, provider, instanceId) => {
        const running = runtime(provider, instanceId)

        if (!running) return null
        const key = purpose === 'control' ? running.controlKey : running.authKey

        return new WebSocket(`ws://127.0.0.1:${String(running.port)}/acp`, [
          `openab.bearer.${key}`,
          'acp.v1',
        ])
      },
      status,
      onChange: (connected, superseded, revoked) => {
        onChange(connected, superseded, revoked)
        if (superseded) stop('Another Ngertiin app on this computer took over the local runtime.')
      },
      ...desktops(status, instances),
    })

    return tunnel
  }),
  log,
}
// The operator's own model provider, from this process's environment (host-provider.ts).
const controller = new LocalRuntimeController(withHostProvider(process.env, deps))

// A desktop appearing or going changes the status; the pool directory says when.
if (desktopPool) watchDesktops(desktopPool, () => tunnel?.sendStatus())
// A Mac shows its own screen (mac-screen.ts); its host, not node, holds the screen permissions.
const macScreen = enableMacScreen(
  dataDir,
  () => tunnel?.sendStatus(),
  e2eMacScreenHost ? 'darwin' : process.platform,
)
const macScreenHost = cliMacScreenHost(bundleRoot, () => owner)
// Keeps this computer's Ngertiin current when idle, as the Desktop does (cli-auto-update.ts).
const autoUpdate = cliAutoUpdate(apiUrl, () => tunnel?.sendStatus())

/** The tunnel's desktops, whose holders ride along with the agents' status. */
function desktops(status: () => LocalRuntimeTunnelStatus, instances?: Instances) {
  if (macScreen) return macScreenDeps(macScreen, status, macScreenHost, instances)
  if (!desktopPool) return {}

  return {
    instances: withDesktopRequests(
      (sessionId) => openDesktop(desktopWrapper, desktopPool, sessionId),
      instances,
    ),
    connectVnc: () => new VncStream(desktopPool),
    status: () => ({ ...status(), ...desktopStatus(desktopWrapper, desktopPool) }),
  }
}

/** One line per agent whenever what the user would see changes. */
function report(): void {
  if (stopping) return
  const { agents } = controller.state()
  const lines = LOCAL_AGENT_PROVIDERS.map((provider) => {
    const agent = agents[provider]
    let detail = 'starting…'

    if (agent.online && agent.cli?.installed && !agent.cli.loggedIn)
      detail = 'not signed in; run `ngertiin agent` in a terminal to sign in'
    else if (agent.online) detail = 'online'
    else if (agent.error) detail = agent.error
    else if (!agent.available) detail = 'not bundled for this computer'

    return `  ${NAMES[provider]}: ${detail}`
  })
  const summary = lines.join('\n')

  if (summary === lastSummary) return
  lastSummary = summary
  console.log(`${new Date().toLocaleTimeString()} ${device.label}\n${summary}`)
}

function stop(message = 'Stopping the local runtimes…'): void {
  if (stopping) process.exit(130)
  stopping = true
  console.log(message)
  void controller.shutdown().then(() => process.exit(0))
}

// With a session the agents follow it (signed out or switched user: stop); a Box stops on revocation.
if (desktop) {
  if (process.ppid !== desktop.parentPid) process.exit(1)
  desktopClosed = () => {
    if (!stopping) stop('The desktop app closed.')
  }
} else if (!deviceCredential)
  setInterval(() => {
    const fresh = currentToken()

    if (!stopping && fresh !== signedIn) stop('Signed out of Ngertiin; stopping the local runtimes.')
  }, 2_000)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => stop())
console.log(`Running this computer's agents for Ngertiin as "${device.label}". Press Ctrl-C to stop.`)
console.log(
  'Agents you move onto this computer can be continued by anyone in that team, and their messages run commands here.',
)
await controller.setUser(owner)
setInterval(() => {
  const { agents, instances = [] } = controller.state()
  const needsRefresh = (cli: AgentCliStatus | null) =>
    cli?.installed === true &&
    (!cli.loggedIn ||
      (cli.credentialExpiresAt && Date.parse(cli.credentialExpiresAt) <= Date.now()))
  const signedOut = LOCAL_AGENT_PROVIDERS.filter((p) => {
    const { online, cli } = agents[p]

    return online && needsRefresh(cli)
  })

  // Added agents follow their own provider's refresh, which also probes every instance.
  const instanceSignedOut = instances.some(({ cli }) => needsRefresh(cli))

  if (!stopping && (signedOut.length || instanceSignedOut))
    void controller.refresh(false, signedOut)
}, 30_000)
await signInClaude(controller, dataDir, owner, prepareAgentHome)
