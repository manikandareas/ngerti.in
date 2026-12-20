import { keyHost, pausedDevice, sharedHost } from '../gallery-runtime/firstChatSamples'
import { claude, cloud, codex, mac, modelConfig, pi, runtime } from '../gallery-runtime/samples'
import { join, noop, previewLogin } from '../gallery-runtime/transport'
import { RUNTIME_INSTANCES_CHANGED } from '../hooks/useRuntimeInstances'
import { AGENT_PROVIDER } from '../types/runtime'

import type { Settings } from './settings'
import type { SessionConfigPick } from '../api/session-config-types'
import type { AgentProvider, RuntimeInstance, RuntimeLoginStatus } from '../types/runtime'
import type { DesktopMode, DesktopRuntimeCommand } from '../workspace-oauth'

function initialAccess({ journey, step, access, mode }: Settings): Settings['access'] {
  if (step === 'accounts' || step === 'authorize') return 'signedOut'
  if (step === 'connect' || step === 'checking') return access === 'personal' ? 'personal' : 'team'
  if (step === 'welcome' && mode === 'web' && journey === 'setup') return 'codex'
  if (['review', 'ready', 'app'].includes(step)) {
    if (access === 'team') return 'research'
    if (access === 'personal' || access === 'signedOut') return 'codex'
  }

  return access
}

function inventory(access: Settings['access']): RuntimeInstance[] {
  switch (access) {
    case 'team':
      return [sharedHost]
    case 'research':
      return [pi]
    case 'personal':
      return []
    case 'signedOut':
      return [runtime('codex', cloud, false), runtime('pi', cloud, false)]
    case 'several':
      return [codex, claude, pi]
    case 'retry':
    case 'models':
    case 'codex':
      return [codex]
  }
}

const refresh = () => window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))

export function computers(settings: Settings, checkAccess: () => void, previousMode?: DesktopMode) {
  const access = initialAccess(settings)
  let paused = settings.journey === 'recovery' && settings.step === 'home'
  let remote = paused ? [keyHost('pausedOwner')] : inventory(access)
  let hasCloud = remote.some((item) => item.local?.deviceId === cloud.deviceId)
  let checking: number | undefined
  let failed = access === 'retry'
  let modelError = access === 'models'
  let mode: DesktopMode =
    previousMode ??
    (settings.mode === 'desktop' && settings.step === 'welcome'
      ? 'full_local_runtime'
      : 'client_only')
  let running = mode !== 'client_only'
  const local =
    settings.runtimes === 'none'
      ? []
      : [
          runtime('claude-code', mac),
          runtime('codex', mac, settings.runtimes === 'ready'),
          ...(settings.runtimes === 'ready' ? [runtime('opencode', mac), runtime('pi', mac)] : []),
        ]
  const instances = () =>
    running && mode === 'full_local_runtime' ? [...local, ...remote] : remote
  let login: RuntimeLoginStatus | undefined

  function localRuntime(command: DesktopRuntimeCommand) {
    if (typeof command === 'object' && command.action === 'set_mode' && command.mode) {
      mode = command.mode
      running = mode !== 'client_only'
    }
    if (command === 'start') {
      running = true
      mode = 'full_local_runtime'
    }
    if (command === 'stop') running = false

    return Promise.resolve({ mode, phase: running ? 'running' : 'stopped', deviceId: mac.deviceId })
  }

  const methods = {
    atlasListRuntimeInstances: () => {
      if (failed) {
        failed = false
        throw new Error('Sample catalog unavailable')
      }

      return instances()
    },
    atlasGetRuntimeModelConfig: (_team: string, id: string, pick: SessionConfigPick) => {
      if (modelError) {
        modelError = false
        throw new Error('Sample model list unavailable')
      }

      return modelConfig(id, pick)
    },
    boxListDevices: () => ({
      devices: [
        ...(hasCloud ? [paused ? pausedDevice('pausedOwner') : cloud] : []),
        ...(running && mode === 'full_local_runtime' ? [mac] : []),
      ],
      cloudComputers: true,
      boxAvailable: true,
      canCreateBox: !hasCloud,
    }),
    boxJoinToken: () => join,
    boxCreate: () => {
      hasCloud = true
      checkAccess()
      checking = window.setTimeout(() => {
        remote = inventory(access === 'team' ? 'research' : 'signedOut')
        refresh()
      }, 1400)

      return cloud
    },
    boxResume: () => {
      paused = false
      remote = [pi]
      refresh()
    },
    boxCreateAgent: (device: string, _team: string, provider: AgentProvider, name?: string) => {
      const list = device === mac.deviceId ? local : remote
      const item = runtime(provider, device === mac.deviceId ? mac : cloud, false, name)

      list.push(item)

      return {
        provider,
        label: name ?? AGENT_PROVIDER[provider].label,
        runtimeId: item.id,
        instanceId: item.id,
      }
    },
    boxRemoveAgent: (device: string, _team: string, id: string) => {
      const list = device === mac.deviceId ? local : remote
      const index = list.findIndex((item) => item.id === id)

      if (index >= 0) list.splice(index, 1)
    },
    atlasStartRuntimeLogin: (_team: string, id: string) => {
      const provider = instances().find((item) => item.id === id)?.provider ?? 'codex'

      login = previewLogin(provider, 'normal')

      return login
    },
    atlasSubmitRuntimeLoginCode: (_team: string, _id: string, _attempt: string, value: string) => {
      if (login?.step?.kind === 'choose') {
        login = previewLogin('opencode', value === 'Anthropic' ? 'input' : 'browser')
      } else if (login) login = { ...login, state: 'connected', codeSubmitted: true }

      return login
    },
    atlasCancelRuntimeLogin: noop,
    atlasGetRuntimeLogin: (_team: string, id: string) => {
      const list = local.some((item) => item.id === id) ? local : remote
      const index = list.findIndex((item) => item.id === id)
      const item = list[index]

      if (index >= 0 && login?.state === 'connected' && item.local) {
        list[index] = {
          ...item,
          local: { ...item.local, signedIn: true, everSignedIn: true },
          chat: { privateComputer: true, keys: [] },
        }
      }

      return login
    },
  }

  function approve(event: MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('a')) return
    event.preventDefault()
    if (
      login?.state === 'awaiting_authorization' &&
      (login.verificationUri || login.step?.kind === 'browser')
    )
      login = { ...login, state: 'connected' }
  }

  document.addEventListener('click', approve, true)

  return {
    instances,
    methods,
    localRuntime,
    desktopMode: () => mode,
    dispose() {
      window.clearTimeout(checking)
      document.removeEventListener('click', approve, true)
    },
  }
}
