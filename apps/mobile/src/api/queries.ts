import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import {
  QueryClient,
  defaultShouldDehydrateQuery,
  focusManager,
  onlineManager,
} from '@tanstack/react-query'
import { persistQueryClientSave } from '@tanstack/react-query-persist-client'
import Constants from 'expo-constants'
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network'
import Storage from 'expo-sqlite/kv-store'
import { updateId } from 'expo-updates'
import { AppState } from 'react-native'

import { ApiError } from './client'
import { servers } from './servers'

import type {
  PersistedClient,
  PersistQueryClientOptions,
} from '@tanstack/react-query-persist-client'
import type { NetworkState } from 'expo-network'

const CACHE = 'query-cache'
const KEPT_MS = 7 * 24 * 60 * 60 * 1000

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // A query dropped from memory would be dropped from disk too.
      gcTime: KEPT_MS,
      retry: (failures, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failures < 2,
    },
  },
})

/** For `PersistQueryClientProvider`. A query marked `meta: { secret: true }` stays in memory. */
export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister: createAsyncStoragePersister({ storage: Storage, key: CACHE }),
  maxAge: KEPT_MS,
  buster: [Constants.expoConfig?.version ?? '0', updateId ?? 'embedded'].join('/'),
  dehydrateOptions: {
    shouldDehydrateQuery: (query) =>
      defaultShouldDehydrateQuery(query) && query.meta?.secret !== true,
    // A paused write would carry what the person typed.
    shouldDehydrateMutation: () => false,
  },
}

/** Every key starts with its server, so one server's data can be dropped. */
export const keys = {
  conversations: (server: string, team: string) => [server, 'conversations', team] as const,
  conversation: (server: string, id: string) => [server, 'conversation', id] as const,
  work: (server: string, team: string, id: string) => [server, 'linked-work', team, id] as const,
  messages: (server: string, conversation: string) => [server, 'messages', conversation] as const,
  permissions: (server: string, conversation: string) =>
    [server, 'permissions', conversation] as const,
  decisions: (server: string, team: string) => [server, 'decisions', team] as const,
  signIns: (server: string, team: string) => [server, 'sign-ins', team] as const,
  devices: (server: string, team: string) => [server, 'devices', team] as const,
  routines: (server: string, team: string) => [server, 'routines', team] as const,
  goals: (server: string, team: string) => [server, 'goals', team] as const,
  boards: (server: string, team: string) => [server, 'boards', team] as const,
  board: (server: string, id: string) => [server, 'board', id] as const,
  projects: (server: string, team: string) => [server, 'projects', team] as const,
  review: (server: string, id: string) => [server, 'review', id] as const,
  patch: (server: string, id: string, path: string, revision: string) =>
    [server, 'patch', id, path, revision] as const,
  account: (server: string) => [server, 'account'] as const,
  teams: (server: string) => [server, 'teams'] as const,
}

servers.onSessionEnd((id) => {
  queryClient.removeQueries({ queryKey: [id] })
  // A pending throttled write must also use the new snapshot.
  void persistQueryClientSave({ queryClient, ...persistOptions })

  // The phone may close before the throttle fires. Keep other servers available offline.
  const saved = Storage.getItemSync(CACHE)

  if (!saved) return
  try {
    const snapshot = JSON.parse(saved) as PersistedClient
    const state = snapshot.clientState

    state.queries = state.queries.filter(({ queryKey }) => queryKey[0] !== id)
    Storage.setItemSync(CACHE, JSON.stringify(snapshot))
  } catch {
    Storage.removeItemSync(CACHE)
  }
})

onlineManager.setEventListener((setOnline) => {
  const update = ({ isConnected }: NetworkState) => setOnline(isConnected !== false)
  const subscription = addNetworkStateListener(update)

  void getNetworkStateAsync()
    .then(update)
    .catch(() => undefined)

  return () => subscription.remove()
})

focusManager.setEventListener((setFocused) => {
  const subscription = AppState.addEventListener('change', (status) =>
    setFocused(status === 'active'),
  )

  return () => subscription.remove()
})
