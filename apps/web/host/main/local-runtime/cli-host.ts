import { callJson } from '../../agent/http.ts'
import { apiUrl } from '../../api-endpoint.ts'
import { machineModel } from '../device-identity-core.ts'
import { readDeviceMetrics } from '../device-metrics.ts'

import { readAgentUsage } from './agent-cli-usage.ts'
import { probeAgentCli } from './agent-cli.ts'
import { podOwnerAgentHome } from './agent-home.ts'
import { withE2eStagedUpdate } from './app-update-request.ts'
import { localFileConnectors } from './attachment-stream.ts'
import { BridgeFiles, bridgeFileConnectors, bridgeFilePolicy } from './bridge-files.ts'
import { cliAutoUpdate } from './cli-auto-update.ts'
import { cliBrowser } from './cli-browser.ts'
import { readCliCache, writeCliCache } from './cli-cache.ts'
import { findBrowser } from './cli-chromium.ts'
import { openHostContext } from './cli-host-context.ts'
import { createHostReporter, watchCliSignIn } from './cli-host-status.ts'
import { signInClaude } from './cli-sign-in.ts'
import { LocalRuntimeController } from './controller.ts'
import { createCuaStreamFactory, forceStopAllCuaHosts } from './cua-stream.ts'
import { desktopStatus, openDesktop, watchDesktops, withDesktopRequests } from './desktop-pool.ts'
import { exitRevoked, ownsMachine } from './device-credential.ts'
import { LocalExecStream } from './exec-stream.ts'
import { withHostProvider } from './host-provider.ts'
import { cliMacScreenHost, enableMacScreen, macScreenDeps } from './mac-screen.ts'
import { bundledModelProbe } from './model-probe.ts'
import { nativeDesktop } from './native-desktop.ts'
import { windowsProjects } from './project-connector.ts'
import { OpenabProcess } from './openab-process.ts'
import { RuntimeTunnelClient } from './tunnel-client.ts'
import { VncStream } from './vnc-stream.ts'

import type { Instances } from './app-update-request.ts'
import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

const {
  bundleRoot,
  dataDir,
  desktop,
  bridgeMode,
  bridgeLocalFiles,
  device,
  bundle,
  currentToken,
  e2eMacScreenHost,
  desktopPool,
  desktopWrapper,
  deviceCredential,
  signedIn,
  owner,
  connectBackend,
  onLocalStop,
  onDesktopClosed,
} = await openHostContext()
let activeCuaLeases = 0

let announcing = Promise.resolve(true)
let inputStopping = false

// Serialize UI changes across simultaneous calls and never acknowledge a stop
// before each affected host has exited. No runtime lifecycle mutex is involved.
function notifyDesktopCuaLease(active: boolean, info?: { session?: string; title?: string }) {
  const url = desktop?.controlUrl
  const token = desktop?.controlToken
  if (!url || !token) return Promise.resolve(!desktop)
  announcing = announcing.then(async () => {
    if (active && inputStopping) return false
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ngertiin-desktop': token },
      body: JSON.stringify({
        active,
        ...(info?.session ? { sessionId: info.session } : {}),
        ...(info?.title ? { title: info.title.slice(0, 160) } : {}),
      }),
      signal: AbortSignal.timeout(2_000),
    }).catch(() => null)
    return response?.ok === true
  })
  return announcing
}
async function handleCuaLeaseChange(active: boolean, info?: { session: string; title?: string }) {
  if (inputStopping) return false
  activeCuaLeases = Math.max(0, activeCuaLeases + (active ? 1 : -1))
  return notifyDesktopCuaLease(activeCuaLeases > 0, info)
}
const log = (message: string, data?: Record<string, unknown>) => {
  if (process.env.NGERTIIN_DEBUG) console.error(`[agent] ${message}`, data ?? '')
}
let stopping = false
let tunnel: RuntimeTunnelClient | undefined
const native = nativeDesktop(desktop, () => tunnel?.sendStatus())
const cua = native
  ? { nativeCua: () => native.ready, connectCua: native.connectCua }
  : process.platform === 'darwin'
    ? { connectCua: createCuaStreamFactory(handleCuaLeaseChange) }
    : {}

// Immediate local Panic / Emergency Stop from Tauri (⌘⇧. or tray menu): kills CUA immediately
// and notifies the backend / VPS run with an explicit `user_local_stop` frame.
function stopInput() {
  if (inputStopping) return
  inputStopping = true
  native?.screen.invalidate()
  const stopped = forceStopAllCuaHosts()
  tunnel?.sendUserLocalStop('Stopped locally by the user.')
  void stopped.then(async () => {
    activeCuaLeases = 0
    if (process.platform === 'darwin') await notifyDesktopCuaLease(false)
    inputStopping = false
  })
}
onLocalStop(stopInput)
if (process.platform === 'darwin') process.on('SIGUSR1', stopInput)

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
    void forceStopAllCuaHosts()
    tunnel?.stop()
    process.exit(0)
  }

  if (desktop) {
    if (process.ppid !== desktop.parentPid) process.exit(1)
    onDesktopClosed(() => {
      if (!stopping) stopBridge('The desktop app closed.')
    })
  } else if (!deviceCredential) {
    setInterval(() => {
      const fresh = currentToken()

      if (!stopping && fresh !== signedIn)
        stopBridge('Signed out of Ngertiin; stopping Device Bridge.')
    }, 2_000)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => stopBridge())

  const files = bridgeLocalFiles ? bridgeFilePolicy(bundleRoot, desktop) : undefined

  tunnel = new RuntimeTunnelClient({
    mode: 'bridge',
    connectBackend,
    onRevoked: () => {
      void forceStopAllCuaHosts()
      tunnel?.stop()
      exitRevoked()
    },
    connectRuntime: () => null,
    ...cua,
    ...cliBrowser(dataDir, findBrowser(), files),
    ...(files ? bridgeFileConnectors(files) : {}),
    status: () => ({
      mode: 'bridge',
      harnessHost: false,
      agents: {},
      backendUrl: apiUrl(),
    }),
    onChange: (_connected, superseded) => {
      if (superseded)
        stopBridge('Another Ngertiin app on this computer took over the Device Bridge.')
    },
  })
  console.log(`Running Ngertiin Device Bridge as "${device.label}" (no local AI harnesses).`)
  tunnel.start()
  // Keep alive until stopped by signal, parent exit, or revocation.
  await new Promise<never>(() => {})
}

const prepareAgentHome = podOwnerAgentHome(owner, dataDir)
const report = createHostReporter(device.label, () => (stopping ? undefined : controller))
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
    const projects = windowsProjects(bundleRoot)

    tunnel = new RuntimeTunnelClient({
      instances,
      activity: autoUpdate.activity,
      sampleMetrics: readDeviceMetrics,
      connectBackend,
      onRevoked: () => {
        void controller.shutdown().then(exitRevoked)
      },
      ...localFileConnectors(() => controller.state(), bundleRoot),
      ...(projects ? { projectProtocol: 'windows-v1' as const } : {}),
      connectExec: () => new LocalExecStream(undefined, projects),
      ...cua,
      ...cliBrowser(dataDir, findBrowser(), new BridgeFiles(async () => null)),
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
  if (native) return native.screen.deps(owner, status, instances)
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

function stop(message = 'Stopping the local runtimes…'): void {
  if (stopping) process.exit(130)
  stopping = true
  console.log(message)
  void controller.shutdown().then(() => process.exit(0))
}

// With a session the agents follow it (signed out or switched user: stop); a Box stops on revocation.
if (desktop) {
  if (process.ppid !== desktop.parentPid) process.exit(1)
  onDesktopClosed(() => {
    if (!stopping) stop('The desktop app closed.')
  })
} else if (!deviceCredential)
  setInterval(() => {
    const fresh = currentToken()

    if (!stopping && fresh !== signedIn)
      stop('Signed out of Ngertiin; stopping the local runtimes.')
  }, 2_000)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => stop())
console.log(
  `Running this computer's agents for Ngertiin as "${device.label}". Press Ctrl-C to stop.`,
)
console.log(
  'Agents you move onto this computer can be continued by anyone in that team, and their messages run commands here.',
)
await controller.setUser(owner)
watchCliSignIn(controller, () => stopping)
await signInClaude(controller, dataDir, owner, prepareAgentHome)
