import { cloud, codex, mac, modelConfig, runtime } from './samples'
import { join, noop, previewLogin } from './transport'

import { AGENT_PROVIDER } from '../types/runtime'

import type { SessionConfigPick } from '../api/session-config-types'
import type { AgentProvider, RuntimeLoginStatus } from '../types/runtime'
import type { DesktopMode, DesktopRuntimeCommand } from '../workspace-oauth'

export function computers(initial: DesktopMode) {
  const remote = [codex]
  let mode = initial
  let running = mode !== 'client_only'
  const local = [runtime('claude-code', mac), runtime('codex', mac, false)]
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
    atlasListRuntimeInstances: instances,
    atlasGetRuntimeModelConfig: (_team: string, id: string, pick: SessionConfigPick) =>
      modelConfig(id, pick),
    boxListDevices: () => ({
      devices: running && mode === 'full_local_runtime' ? [cloud, mac] : [cloud],
      cloudComputers: true,
      boxAvailable: true,
      canCreateBox: false,
    }),
    boxJoinToken: () => join,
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
      document.removeEventListener('click', approve, true)
    },
  }
}
