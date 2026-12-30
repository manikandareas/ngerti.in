// Komputer: each Computer with what runs on it.
import { useIsFocused } from 'expo-router'
import { useMemo } from 'react'

import { useConversations, useTeamQuery } from '../../api/hooks'
import { isBot, isRunning } from '../chat/bots'
import { deviceOf, rooms } from '../office/rooms'

import { keyOf, statusOf, teamPath } from './query'

import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { AgentDevice, AgentDeviceList } from '../../../../web/src/api/device-types'

// Usage figures and Computers send no events.
const QUIET_MS = 30_000

/** The part of `GET /teams/:t/agent-runtimes` this page reads. */
export type Runtime = {
  id: string
  label: string
  provider: string
  status: 'active' | 'disabled'
  local?: {
    ownerUserId?: string
    deviceId: string
    agentLabel?: string
    accountLabel?: string
    signedIn: boolean | null
  }
  /** `blocked` says why a chat cannot run on it. An older server sends no `chat`. */
  chat?: {
    blocked?: string
    privateComputer?: boolean
    keys?: {
      connectionId: string
      label: string
      managed?: boolean
      blocked?: string
      scope: 'org' | 'personal'
    }[]
  }
  deletion?: unknown
  notReady?: boolean
}

export type ComputerRow = {
  id: string
  name: string
  /** `mac` is a person's own computer, whatever its `platform`. */
  kind: 'mac' | 'box' | 'cloud'
  platform: string
  mode?: NonNullable<AgentDevice['mode']>
  awake: boolean
  canWake: boolean
  /** 0 to 1, only while the Computer reports them. */
  cpu?: number
  memory?: number
  runtimes: {
    id: string
    name: string
    provider: string
    account?: string
    providerConnectionId?: string
    scope?: 'personal' | 'org'
    signIn: 'signedIn' | 'signedOut' | 'unknown' | 'blocked'
  }[]
  /** Code Tasks running there now. */
  tasks: number
  screen?: { runtimeId: string }
}

export function runtimeStatus({ chat, local }: Runtime) {
  if (chat?.blocked === 'sign_in_required' || local?.signedIn === false) return 'signedOut'
  if (chat?.blocked) return 'blocked'

  return local?.signedIn ? 'signedIn' : 'unknown'
}

export const canStartBot = (status: ComputerRow['runtimes'][number]['signIn']) =>
  status === 'signedIn' || status === 'unknown'

export function botAccounts(runtime: Runtime): ComputerRow['runtimes'] {
  const { id, provider, chat, local } = runtime

  if (
    runtime.status !== 'active' ||
    runtime.deletion ||
    runtime.notReady ||
    chat?.privateComputer === false
  )
    return []
  const base = { id, provider, name: local?.agentLabel ?? runtime.label }
  const signIn = runtimeStatus(runtime)
  const choices: ComputerRow['runtimes'] = []

  if (canStartBot(signIn)) choices.push({ ...base, signIn, account: local?.accountLabel })
  if (chat?.privateComputer)
    for (const key of chat.keys ?? []) {
      if (!key.blocked && !key.managed)
        choices.push({
          ...base,
          signIn: 'signedIn',
          providerConnectionId: key.connectionId,
          account: key.label,
          scope: key.scope,
        })
    }

  return choices
}

export function computerRows(
  devices: readonly AgentDevice[],
  conversations: readonly AgentConversation[],
  runtimes: readonly Runtime[] = [],
): ComputerRow[] {
  // The office already says who is awake and who can be woken.
  const views = rooms(devices, [], new Set())
  const running = conversations
    .filter(
      (row) =>
        row.workspace?.projectId &&
        !row.archivedAt &&
        row.isOwner !== false &&
        row.kind !== 'channel' &&
        !isBot(row) &&
        isRunning(row),
    )
    .map((row) => row.workspace?.computer?.deviceId ?? deviceOf(row.runtimeId))

  return devices.map((device, i) => {
    const { deviceId, box, access, desktopRuntimeId } = device
    const metrics = device.metricsStatus === 'live' ? device.metrics : undefined

    return {
      id: deviceId,
      name: device.label,
      kind: device.ref?.kind === 'vps_org' ? 'cloud' : box ? 'box' : 'mac',
      platform: device.platform,
      mode: device.mode,
      awake: views[i].power === 'on',
      canWake: views[i].canWake,
      ...(metrics
        ? {
            cpu: metrics.cpuPercent / 100,
            ...(metrics.memory.total ? { memory: metrics.memory.used / metrics.memory.total } : {}),
          }
        : {}),
      runtimes:
        device.mode === 'bridge'
          ? []
          : runtimes
              .filter(({ local, status }) => status === 'active' && local?.deviceId === deviceId)
              .map((runtime) => ({
                id: runtime.id,
                name: runtime.local?.agentLabel ?? runtime.label,
                provider: runtime.provider,
                signIn: runtimeStatus(runtime),
              })),
      tasks: running.filter((at) => at === deviceId).length,
      ...(desktopRuntimeId &&
      (device.mode !== 'bridge' || access === 'owner') &&
      (access === 'owner' || access === 'manage')
        ? { screen: { runtimeId: desktopRuntimeId } }
        : {}),
    }
  })
}

/** Call `refetch` after `useWake` reports back. */
export function useComputers() {
  const focused = useIsFocused()
  const devices = useTeamQuery({
    key: keyOf('devices', 'metrics'),
    read: async (api, teamId) =>
      (await api.get<AgentDeviceList>('/agent/devices', { teamId, metrics: true })).devices,
    enabled: focused,
    every: () => QUIET_MS,
  })
  const runtimes = useTeamQuery({
    key: keyOf('runtimes'),
    read: async (api, teamId) =>
      (await api.get<{ runtimes: Runtime[] }>(`${teamPath(teamId)}/agent-runtimes`)).runtimes,
    enabled: focused,
    every: () => QUIET_MS,
  })
  const conversations = useConversations()
  const rows = useMemo(
    () => computerRows(devices.data ?? [], conversations.data ?? [], runtimes.data),
    [devices.data, conversations.data, runtimes.data],
  )

  return {
    status: statusOf(devices, runtimes),
    accounts: (deviceId: string) =>
      devices.data?.some((d) => d.deviceId === deviceId && d.mode === 'bridge')
        ? []
        : (runtimes.data ?? []).filter((r) => r.local?.deviceId === deviceId).flatMap(botAccounts),
    rows,
    refetch: (): Promise<unknown> =>
      Promise.all([devices.refetch(), runtimes.refetch(), conversations.refetch()]),
  }
}
