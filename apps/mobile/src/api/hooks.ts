import { skipToken, useQuery } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { useOnline } from '../kit/use-now'

import { mergeRefetches, queriesFor, watchTeam } from './events'
import { keys, queryClient } from './queries'
import { servers } from './servers'
import { useServer } from './use-server'

import type { Api, Query } from './client'
import type { AgentTrigger } from '../../../web/src/api/agent-trigger-types'
import type { AgentConversation, AgentConversationsPage } from '../../../web/src/api/agent-types'
import type { AgentDevice, AgentDeviceList } from '../../../web/src/api/device-types'
import type { QueryKey, UseQueryResult } from '@tanstack/react-query'

// A command that starts to wait sends no event, so a list with a turn under way is read again.
const RUNNING_MS = 5_000
// Computers, Routines and Goals send no events at all.
const QUIET_MS = 30_000
const MAX_PAGES = 10

/** A Goal as `GET /agent/goals` lists it. */
export type Goal = {
  id: string
  sessionId: string
  title: string
  objective: string
  progress: string
  state: 'active' | 'paused' | 'stopped' | 'completed'
  workState: 'ready' | 'waiting' | 'blocked' | 'completion_pending'
  nextRunAt: string | null
  revision: number
  updatedAt: string
}

/** A Board as `GET /agent/boards` lists it. */
export type Board = {
  id: string
  owner_id: string
  visibility: 'team' | 'private'
  name: string
  key_prefix: string
  description: string | null
  is_default: boolean
  starred: boolean
  revision: number
}

/** The active server while its session is good. */
export function useSession(): ReturnType<typeof useServer> {
  const active = useServer()
  const signedIn = useSyncExternalStore(
    servers.subscribe,
    () => active !== null && servers.signedIn(active.server.id),
  )

  return signedIn ? active : null
}

/** Follows a conversation listing to its last page. */
export async function everyPage(
  api: Api,
  query: Query,
  first?: AgentConversationsPage,
): Promise<AgentConversation[]> {
  const rows: AgentConversation[] = []
  let page = first ?? (await api.get<AgentConversationsPage>('/agent/conversations', query))

  // shortcut: at most 1,000 rows per listing, use search beyond that.
  for (let read = 1; ; read++) {
    rows.push(...page.conversations)
    if (!page.nextCursor || read === MAX_PAGES) return rows
    page = await api.get<AgentConversationsPage>('/agent/conversations', {
      ...query,
      cursor: page.nextCursor,
    })
  }
}

// The order in which the server batches them for `sidebar`.
const LISTINGS: Query[] = [
  { scope: 'mine' },
  { scope: 'shared' },
  { scope: 'mine', kind: 'channel' },
  { scope: 'shared', kind: 'channel' },
]

async function readConversations(api: Api, teamId: string): Promise<AgentConversation[]> {
  const base = { teamId, archived: 'exclude', sort: 'activity', limit: 100 }
  // One call for the first page of each. An older server ignores `sidebar`.
  const { pages } = await api.get<{ pages?: AgentConversationsPage[] }>('/agent/conversations', {
    teamId,
    sidebar: true,
  })
  const lists = await Promise.all(
    LISTINGS.map((listing, i) => everyPage(api, { ...base, ...listing }, pages?.[i])),
  )
  const rows = new Map(lists.flat().map((row) => [row.sessionId, row]))

  return [...rows.values()].sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
}

const isRunning = (row: AgentConversation): boolean =>
  !!row.activeRun || row.runtimeState?.state === 'active'

type Read<T> = {
  key: (server: string, team: string) => QueryKey
  read: (api: Api, teamId: string) => Promise<T>
  /** How soon to read again without an event. */
  every?: (data: T | undefined) => number | false
  /** Kept in memory only. */
  secret?: true
  /** `false` waits, showing what is already read. */
  enabled?: boolean
}

/** A query of the active server and team. */
export function useTeamQuery<T>({ key, read, every, secret, enabled = true }: Read<T>) {
  const active = useServer()
  const session = useSession()

  return useQuery({
    queryKey: active ? key(active.server.id, active.server.teamId) : ['no-server'],
    queryFn: session && enabled ? () => read(session.api, session.server.teamId) : skipToken,
    refetchInterval: ({ state }) => every?.(state.data) ?? false,
    ...(secret ? { meta: { secret } } : {}),
  })
}

/** Bots, tasks and groups that are not archived, newest activity first. */
export const useConversations = (): UseQueryResult<AgentConversation[]> =>
  useTeamQuery({
    key: keys.conversations,
    read: readConversations,
    // A DM can change before its Bot starts. The server may then go quiet until a decision.
    every: (rows) => (rows?.some(isRunning) ? RUNNING_MS : QUIET_MS),
  })

export const useDevices = (): UseQueryResult<AgentDevice[]> =>
  useTeamQuery({
    key: keys.devices,
    read: async (api, teamId) =>
      (await api.get<AgentDeviceList>('/agent/devices', { teamId })).devices,
    every: () => QUIET_MS,
  })

export const useRoutines = (): UseQueryResult<AgentTrigger[]> =>
  useTeamQuery({
    key: keys.routines,
    read: (api, teamId) => api.get(`/teams/${encodeURIComponent(teamId)}/agent-triggers`),
    every: () => QUIET_MS,
  })

/** This person's 20 latest Goals. */
export const useGoals = (): UseQueryResult<Goal[]> =>
  useTeamQuery({
    key: keys.goals,
    read: async (api, teamId) =>
      (await api.get<{ goals: Goal[] }>('/agent/goals', { teamId })).goals,
    every: () => QUIET_MS,
  })

export const useBoards = (): UseQueryResult<Board[]> =>
  useTeamQuery({
    key: keys.boards,
    read: async (api, teamId) =>
      (await api.get<{ boards: Board[] }>('/agent/boards', { teamId })).boards,
  })

const onAppState = (listener: () => void) => {
  const subscription = AppState.addEventListener('change', listener)

  return () => subscription.remove()
}
// iOS is `inactive` under a system prompt such as Face ID; the app is still on screen.
const inForeground = () => AppState.currentState !== 'background'

/** Keeps the lists live. Call it once, in the root layout. */
export function useTeamEvents(): void {
  const session = useSession()
  const online = useOnline()
  const foreground = useSyncExternalStore(onAppState, inForeground)

  useEffect(() => {
    if (!session || !foreground || !online) return

    const { api, server } = session
    const stop = new AbortController()
    const refetches = mergeRefetches(queryClient)

    void watchTeam(
      api,
      server.teamId,
      (event) => refetches.add(queriesFor(event, server)),
      stop.signal,
    )

    return () => {
      stop.abort()
      refetches.stop()
    }
  }, [session, foreground, online])
}
