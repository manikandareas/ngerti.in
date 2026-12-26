// Only the non-secret preference lives in SQLite.
import * as SecureStore from 'expo-secure-store'
import Storage from 'expo-sqlite/kv-store'

import type { Api } from '../api/client'
import type { Server } from '../api/servers'

export type Preference = {
  enabled: boolean
  answers: boolean
  deviceId?: string
  registeredAt?: number
  pendingRemoval?: boolean
}

const name = (id: string) => `phone.${id}`
const key = (id: string) => `notification.${id}`
const listeners = new Set<() => void>()
const empty = { enabled: false, answers: false }

/** Re-read on each action, including a headless Android process. */
export function preference(id: string): Preference {
  const saved = Storage.getItemSync(name(id))

  return saved ? (JSON.parse(saved) as Preference) : empty
}

export const proposed = (id: string) => Storage.getItemSync(name(id)) !== null

let version = 0

export const preferenceVersion = () => version

function publish() {
  version++
  for (const listener of listeners) listener()
}

export function onPreference(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function remember(id: string, next: Preference) {
  Storage.setItemSync(name(id), JSON.stringify(next))
  publish()
}

type Device = { token: string; platform: 'ios' | 'android' }

export async function rememberDevice(id: string, { token, platform }: Device) {
  await SecureStore.setItemAsync(key(id), JSON.stringify({ token, platform }), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  })
}

/** A failure during sign-out must never prevent ending the session. */
export async function unregister(server: Server, api: Api) {
  const saved = await SecureStore.getItemAsync(key(server.id))

  if (!saved) return
  const { token, platform } = JSON.parse(saved) as Device
  const path = `/push/devices/${encodeURIComponent(token)}?platform=${platform}`

  await api.raw(path, { method: 'DELETE', signal: AbortSignal.timeout(4000) })
  await SecureStore.deleteItemAsync(key(server.id))
}

export function forgetDevice(id: string) {
  if (proposed(id)) Storage.removeItemSync(name(id))
  void SecureStore.deleteItemAsync(key(id)).catch(() => undefined)
  publish()
}
