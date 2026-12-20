import { RUNTIME_INSTANCES_CHANGED } from '../hooks/useRuntimeInstances'
import { AGENT_PROVIDER } from '../types/runtime'

import { homeCatalog, privateAccounts, pausedDevice } from './firstChatSamples'
import { openStep } from './journeys'
import { claude, cloud, codex, mac, runtime } from './samples'
import { join, noop } from './transport'

import type { Route } from './journeys'
import type { moveSample } from './samples'
import type { AgentDevice } from '../api/device-types'
import type { AgentProvider, RuntimeInstance } from '../types/runtime'
import type { DesktopRuntimeCommand, DesktopMode } from '../workspace-oauth'

const bridge = window as Window & { ngertiinDesktop?: unknown }

function accounts(device: AgentDevice, route: Route, target: RuntimeInstance) {
  const {
    journey,
    current: { screen },
    state,
  } = route

  const signedOut = runtime('codex', device, false)
  const personal = runtime(claude.provider, device)

  if (screen === 'firstEmpty' || (screen === 'first' && state === 'empty')) return [signedOut]
  if (screen === 'first') return privateAccounts(state)
  if (screen === 'welcome') return privateAccounts(state)
  if (['import', 'bundle'].includes(screen) && device !== cloud) return []
  if (screen === 'saved') return [claude, target]
  if (['import', 'bundle'].includes(screen)) return [claude, codex]
  if (['rent', 'cloud'].includes(journey.id))
    return [signedOut, runtime(claude.provider, device, false)]

  return [personal, signedOut]
}

export function createComputers(
  route: Route,
  move: ReturnType<typeof moveSample>,
  follow: (step: string, resetState?: boolean | string) => void,
  live: () => boolean,
) {
  const {
    journey,
    current: { screen },
    state,
  } = route
  const desktop = journey.id === 'desktop' || state === 'desktop'
  const renting = journey.id === 'rent'
  const isRunning = mockDesktop(desktop, screen, state, follow)
  const fromHome = ['home', 'personal', 'workspace'].includes(journey.id)
  let created =
    fromHome &&
    (['homeReady', 'accounts', 'codex'].includes(screen) ||
      (screen === 'intro' && state !== 'later'))
  let retry = state === 'retry'
  let connection = screen === 'waiting' ? 'waiting' : state
  let extra: RuntimeInstance | undefined
  let loggedIn: string | undefined
  const single =
    state === 'single' ||
    ['saved', 'resumeBot', 'welcome'].includes(screen) ||
    ['first', 'cloud', 'pending', 'grant', 'resume'].includes(journey.id)
  const devices = (): AgentDevice[] => {
    if (fromHome) return created ? [cloud] : []
    if ((screen === 'pausedChat' && connection !== 'restored') || connection === 'pausedOwner')
      return [pausedDevice(state)]

    if (desktop) return isRunning() ? [mac] : []
    if (
      ['computer', 'bot', 'setup', 'rent', 'rented', 'join', 'onboarding'].includes(screen) &&
      !created
    )
      return []
    if (['paused', 'offline'].includes(connection)) return [pausedDevice(connection)]
    if (connection === 'waiting')
      return [{ ...cloud, online: false, box: { provider: 'docker', state: 'connecting' } }]
    if (journey.id === 'join') return [mac]

    if (created || single) return [cloud]

    return [cloud, move.device].filter((device, index) => !index || device !== cloud)
  }
  const instances = () => {
    if (screen === 'resumeBot') return [codex]
    const list =
      homeCatalog(route, created, connection) ??
      devices().flatMap((device) => accounts(device, route, move.target))

    if (journey.id === 'onboarding' && created && connection === 'normal')
      list.push(runtime('pi', cloud, false))
    if (extra) list.push(extra)

    return list.map((item) =>
      item.id === loggedIn && item.local
        ? {
            ...item,
            local: { ...item.local, signedIn: true as const },
            chat: { privateComputer: true, keys: [] },
          }
        : item,
    )
  }

  const methods = {
    atlasListRuntimeInstances: () => {
      if (retry) {
        retry = false
        throw new Error('Sample catalog unavailable')
      }

      return instances()
    },
    boxListDevices: () => {
      if (state === 'checking') return new Promise<never>(noop)

      return {
        devices: devices(),
        boxAvailable: true,
        canCreateBox: !created,
        cloudComputers: !renting,
      }
    },
    boxResume: () => {
      connection = 'restored'
      if (screen === 'pausedChat') openStep(journey, 'restored')
      else if (journey.id === 'pending') follow('restoredBot')
      else if (screen === 'accounts') follow('accounts', true)
    },
    boxJoinToken: () => {
      follow('join')

      return join
    },
    boxCreate: () => {
      created = true
      if (fromHome) {
        connection = 'waiting'
        if (screen !== 'intro') follow('homeCheck')
        if (screen !== 'homeCheck')
          setTimeout(() => {
            if (!live()) return
            connection = 'normal'
            window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
            if (screen === 'intro') follow('intro', 'teamReady')
            else follow(journey.id === 'personal' ? 'accounts' : 'homeReady')
          }, 2200)
      } else if (renting) follow('rented')
      else {
        connection = 'waiting'
        follow('waiting')
        setTimeout(() => {
          if (!live()) return
          connection = 'normal'
          if (journey.id === 'onboarding')
            window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
          follow('accounts')
        }, 1800)
      }

      return cloud
    },
    boxUsage: usage,
    boxCreateAgent: (deviceId: string, _team: string, provider: AgentProvider, name?: string) => {
      extra = runtime(provider, deviceId === mac.deviceId ? mac : cloud, false, name)

      return {
        provider,
        label: name ?? AGENT_PROVIDER[provider].label,
        runtimeId: extra.id,
        instanceId: 'demo',
      }
    },
    boxRemoveAgent: noop,
  }

  return {
    methods,
    instances,
    signIn(id: string) {
      loggedIn = id
    },
    retryConnection() {
      if ((journey.id === 'pending' || screen === 'intro') && connection === 'offline') {
        connection = 'restored'
        follow('restoredBot')

        return
      }
      if (!['offline', 'waiting'].includes(connection)) return
      connection = 'normal'
      follow('accounts')
    },
  }
}

function usage() {
  return {
    limitVcpus: 8,
    subscribed: true,
    usedVcpus: 0,
    boxVcpus: 2,
    billingUrl: null,
    sizes: [
      { vcpus: 2, memMiB: 4096 },
      { vcpus: 4, memMiB: 8192 },
    ],
  }
}

function mockDesktop(
  desktop: boolean,
  screen: string,
  state: string,
  follow: (step: string) => void,
) {
  let running = screen === 'registered' && state === 'list'
  let mode: DesktopMode = screen === 'onboarding' ? 'client_only' : 'full_local_runtime'

  if (desktop) {
    bridge.ngertiinDesktop = {
      projectDeviceId: () => Promise.resolve(mac.deviceId),
      localRuntime: (command: DesktopRuntimeCommand) => {
        if (typeof command === 'object' && command.action === 'set_mode' && command.mode) {
          mode = command.mode
          running = mode === 'full_local_runtime'
        }
        if (command === 'start' || command === 'stop') {
          running = command === 'start'
          follow(running ? 'registered' : 'local')
        }

        return Promise.resolve({
          mode,
          phase: running ? 'running' : 'stopped',
          deviceId: mac.deviceId,
        })
      },
    }
  } else delete bridge.ngertiinDesktop

  return () => running
}
