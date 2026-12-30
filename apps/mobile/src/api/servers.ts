import * as SecureStore from 'expo-secure-store'
import Storage from 'expo-sqlite/kv-store'

import { forgetDevice, unregister } from '../system/push-store'

import { createApi } from './client'

/** `id` names the keychain entry: letters, digits, `.`, `-` and `_` only. */
export type Server = {
  id: string
  origin: string
  name: string
  user: { id: string; name: string }
  teamId: string
}

type State = { list: Server[]; activeId: string | null; signedOut: string[] }

const STORE_KEY = 'servers'
const PRIVATE_NAMES = ['localhost', '[::1]']
// 127/8, 10/8, 192.168/16 and 172.16/12.
const PRIVATE_IPV4 = /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d+)+$/

const isPrivate = (host: string) =>
  PRIVATE_NAMES.includes(host) || (PRIVATE_IPV4.test(host) && host.split('.').length === 4)

/** The origin to talk to, or `null` when the input is not one the app may use. */
export function normalizeOrigin(input: string, dev = false): string | null {
  const text = input.trim()

  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`)

    if (!url.hostname || /\s|%/.test(url.hostname)) return null
    if (url.protocol === 'https:') return url.origin

    return dev && url.protocol === 'http:' && isPrivate(url.hostname) ? url.origin : null
  } catch {
    return null
  }
}

let state: State | undefined
const listeners = new Set<() => void>()
const sessionListeners = new Set<(id: string) => void>()
const removeListeners = new Set<(id: string) => void>()

function read(): State {
  if (!state) {
    const saved = Storage.getItemSync(STORE_KEY)

    state = saved ? (JSON.parse(saved) as State) : { list: [], activeId: null, signedOut: [] }
  }

  return state
}

function write(next: State): void {
  state = next
  Storage.setItemSync(STORE_KEY, JSON.stringify(next))
  for (const listener of listeners) listener()
}

const find = (id: string) => read().list.find((server) => server.id === id)
const tokenKey = (id: string) => `session.${id}`
const endSession = (id: string) => {
  forgetDevice(id)
  for (const listener of sessionListeners) listener(id)
}
const forget = (id: string) => {
  endSession(id)
  for (const listener of removeListeners) listener(id)
}

/** The session is over: drop its token and keep the server, to sign in again. */
async function expire(id: string): Promise<void> {
  if (!find(id) || read().signedOut.includes(id)) return

  write({ ...read(), signedOut: [...read().signedOut, id] })
  endSession(id)
  await SecureStore.deleteItemAsync(tokenKey(id))
}

async function token(id: string, owner = find(id)): Promise<string | null> {
  const current = () => owner && find(id) === owner && !read().signedOut.includes(id)

  if (!current()) return null
  const session = await SecureStore.getItemAsync(tokenKey(id))

  if (!current()) return null

  // A restored backup brings the list but not the keychain.
  if (!session) await expire(id)

  return session
}

/** `list` and `active` return the same objects until something changes. */
export const servers = {
  list: (): Server[] => read().list,
  active: (): Server | null => find(read().activeId ?? '') ?? null,
  signedIn: (id: string): boolean => !!find(id) && !read().signedOut.includes(id),
  token,
  expire,

  /** Saves a signed-in server and makes it the active one. */
  async add(server: Server, session: string): Promise<void> {
    await SecureStore.setItemAsync(tokenKey(server.id), session, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    })

    const old = find(server.id)
    const { list, signedOut } = read()

    // Another account must not see what the last one left behind.
    if (
      old &&
      (old.user.id !== server.user.id ||
        old.teamId !== server.teamId ||
        old.origin !== server.origin)
    )
      forget(server.id)
    write({
      list: old ? list.map((s) => (s.id === server.id ? server : s)) : [...list, server],
      activeId: server.id,
      signedOut: signedOut.filter((id) => id !== server.id),
    })
  },

  switchTeam(server: Server, team: { id: string; name: string }) {
    if (servers.active() !== server || !servers.signedIn(server.id) || server.teamId === team.id)
      return
    forget(server.id)
    write({
      ...read(),
      list: read().list.map((s) => (s === server ? { ...s, teamId: team.id, name: team.name } : s)),
    })
  },

  activate(id: string): void {
    if (find(id)) write({ ...read(), activeId: id })
  },

  async remove(id: string): Promise<void> {
    const server = find(id)

    if (!server) return

    const session = await SecureStore.getItemAsync(tokenKey(id))

    if (find(id) !== server) return
    if (session) {
      const api = createApi({
        origin: server.origin,
        token: () => Promise.resolve(session),
        onSignedOut: () => undefined,
      })

      await unregister(server, api).catch(() => undefined)
      // An unreachable server must not keep the person from leaving it.
      await api.send('DELETE', '/auth/sessions/current').catch(() => undefined)
    }

    if (find(id) !== server) return
    await SecureStore.deleteItemAsync(tokenKey(id))
    if (find(id) !== server) return

    const { list, activeId, signedOut } = read()
    const rest = list.filter((s) => s.id !== id)

    write({
      list: rest,
      activeId: activeId === id ? (rest[0]?.id ?? null) : activeId,
      signedOut: signedOut.filter((other) => other !== id),
    })
    forget(id)
  },

  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },

  /** Discard server data on revocation too. Unsent drafts wait for the same account. */
  onSessionEnd: (listener: (id: string) => void): (() => void) => {
    sessionListeners.add(listener)

    return () => {
      sessionListeners.delete(listener)
    }
  },

  /** Runs when the data kept for a server must be dropped. */
  onRemove: (listener: (id: string) => void): (() => void) => {
    removeListeners.add(listener)

    return () => {
      removeListeners.delete(listener)
    }
  },
}
