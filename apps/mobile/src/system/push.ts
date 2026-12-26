import { applicationId, getIosPushNotificationServiceEnvironmentAsync } from 'expo-application'
import Constants from 'expo-constants'
import { randomUUID } from 'expo-crypto'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'

import { setOrigins } from '../../modules/decision-actions'
import { servers } from '../api/servers'
import { apiFor } from '../api/use-server'

import { onPreference, preference, remember, rememberDevice, unregister } from './push-store'
import { scopeOf, serverFor } from './routes'

import type { MobileConfig } from '../api/config'
import type { Server } from '../api/servers'

const DAY = 86_400_000
const projectId: unknown = Constants.expoConfig?.extra?.fcmProjectId
const queue = new Map<string, Promise<unknown>>()
let startToken: string | undefined
let rotatedToken: string | undefined

export type Registration = 'on' | 'refused' | 'unsupported'
export const current = (server: Server) => serverFor(scopeOf(server)) === server

export const otherAccount = (server: Server) =>
  servers
    .list()
    .some((s) => s.id !== server.id && s.origin === server.origin && preference(s.id).enabled)

export function supported(config?: MobileConfig) {
  if (Platform.OS === 'android')
    return Boolean(config?.features?.push?.android && typeof projectId === 'string' && projectId)

  return Platform.OS === 'ios' && Boolean(config?.features?.push?.ios)
}

export const allowed = () =>
  servers
    .list()
    .filter((server) => {
      const { enabled, answers } = preference(server.id)

      return enabled && answers && servers.signedIn(server.id)
    })
    .map(scopeOf)

export function syncOrigins() {
  const sync = () => setOrigins(allowed())
  const stopServers = servers.subscribe(sync)
  const stopPreferences = onPreference(sync)

  sync()

  return () => {
    stopServers()
    stopPreferences()
  }
}

/** Serialize preference changes and token rotations per origin, including an account switch. */
function serial<T>(server: Server, action: () => Promise<T>) {
  const previous = queue.get(server.origin) ?? Promise.resolve()
  const next = previous.then(action, action).finally(() => {
    if (queue.get(server.origin) === next) queue.delete(server.origin)
  })

  queue.set(server.origin, next)

  return next
}

export async function iosEnvironment() {
  const entitlement = await getIosPushNotificationServiceEnvironmentAsync()

  if (!entitlement) return null

  return entitlement === 'development' ? 'sandbox' : 'production'
}

async function phone(token?: string) {
  const platform = Platform.OS
  const bundleId = applicationId

  if ((platform !== 'android' && platform !== 'ios') || !bundleId) return null
  const environment = platform === 'ios' ? await iosEnvironment() : 'production'

  if (!environment) return null
  const raw = token ?? (await Notifications.getDevicePushTokenAsync()).data

  if (typeof raw !== 'string' || !raw) return null

  return {
    token: raw,
    platform,
    environment,
    bundleId,
    ...(platform === 'android' ? { projectId } : { liveActivityStartToken: startToken }),
  }
}

type Options = { answers?: boolean; refresh?: boolean; token?: string; force?: boolean }

export function registerPush(server: Server, options: Options = {}): Promise<Registration> {
  return serial<Registration>(server, async () => {
    const { id } = server
    const previous = preference(id)

    if (!current(server) || (options.refresh && !previous.enabled)) return 'unsupported'
    if (options.refresh && !options.force && Date.now() - (previous.registeredAt ?? 0) < DAY)
      return 'on'
    const api = apiFor(server)

    if (!supported(await api.get<MobileConfig>('/mobile/config')) || !current(server))
      return 'unsupported'
    let permission = await Notifications.getPermissionsAsync()

    if (!permission.granted && !options.refresh && permission.canAskAgain)
      permission = await Notifications.requestPermissionsAsync()
    if (!permission.granted) {
      if (current(server)) {
        remember(id, {
          ...previous,
          enabled: false,
          answers: false,
          pendingRemoval: previous.enabled,
        })
        if (previous.enabled) await remove(server)
      }

      return 'refused'
    }
    const device = await phone(options.token)

    if (!device || !current(server)) return 'unsupported'
    const deviceId = previous.deviceId ?? randomUUID()
    const answers = options.answers ?? previous.answers

    // Keep the address for logout even if the PUT succeeds but its acknowledgement is lost.
    await rememberDevice(id, device)
    if (!current(server)) return 'unsupported'
    await api.send('PUT', '/push/devices', { ...device, deviceId, lockScreenAnswers: answers })
    if (!current(server)) return 'unsupported'
    // One APNs/FCM address can only belong to one account on the same server.
    for (const other of servers.list()) {
      if (other.id !== id && other.origin === server.origin && preference(other.id).enabled)
        remember(other.id, { enabled: false, answers: false })
    }
    remember(id, { enabled: true, answers, deviceId, registeredAt: Date.now() })

    return 'on'
  })
}

async function remove(server: Server) {
  if (!current(server)) return
  const disabled = { enabled: false, answers: false, deviceId: preference(server.id).deviceId }

  remember(server.id, { ...disabled, pendingRemoval: true })
  await unregister(server, apiFor(server))
  if (current(server)) remember(server.id, disabled)
}

export const disablePush = (server: Server) => serial(server, () => remove(server))

export function refreshDevices(token?: string, force = false) {
  for (const server of servers.list()) {
    if (!servers.signedIn(server.id)) continue
    const { pendingRemoval, enabled } = preference(server.id)

    if (pendingRemoval) void disablePush(server).catch(() => undefined)
    else if (enabled)
      void registerPush(server, { refresh: true, token, force }).catch(() => undefined)
  }
}

export function rotateToken(token: string) {
  if (token === rotatedToken) return
  rotatedToken = token
  refreshDevices(token, true)
}

export function rotateStartToken(token: string) {
  if (token === startToken) return
  startToken = token
  refreshDevices(undefined, true)
}
