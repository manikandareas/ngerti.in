// The backend's push of which conversations changed (#3523): a Bot chat on screen reads
// again as soon as it changes, instead of on a 4 s poll.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'

import { queryKeys } from '../../lib/query/keys.ts'

import type { QueryClient } from '@tanstack/react-query'

type Change = {
  teamId: string
  sessionId: string | null
  connected?: boolean
  projectRegistry?: true
  workspaceChanged?: true
  listingChanged?: true
}

// Teams whose push stream is up. Any other team's chats poll: before the first connect, while
// it is down (an error, a proxy that blocks it), or on a backend without it (#3914).
const connected = new Set<string>()

/** Whether a team's chats hear of their changes now, so they need no poll. */
export const pushed = (teamId: string) => connected.has(teamId)

const watchers = new Set<() => void>()
const watch = (changed: () => void) => {
  watchers.add(changed)

  return () => watchers.delete(changed)
}

/** `pushed`, re-rendering when it changes. */
export const usePushed = (teamId: string) => useSyncExternalStore(watch, () => pushed(teamId))

type Cached = { agents?: { sessionId: string }[] } | undefined

// A burst during a listing needs one fresh read after it, without cancelling
// and restarting all four pages for every event. Scope it to this cache entry.
const pending = new WeakSet<object>()
function refreshListing(client: QueryClient, teamId: string) {
  const filters = { queryKey: queryKeys.agentSessions(teamId), exact: true }
  const query = client.getQueryCache().find(filters)
  if (!query || pending.has(query)) return
  if (query.state.fetchStatus !== 'fetching') {
    void client.invalidateQueries(filters)
    return
  }
  pending.add(query)
  void client.invalidateQueries(filters, { cancelRefetch: false }).finally(() => {
    pending.delete(query)
    if (client.getQueryCache().find(filters) === query) void client.invalidateQueries(filters)
  })
}

/**
 * One change: that chat reads again, and so does every chat that has it as a member, which shows
 * its name and face (renaming a Bot renames its chat). The stream coming up or going down reads
 * every chat of the team again, which also starts or stops its poll.
 */
export function applyChange(
  client: QueryClient,
  { teamId, sessionId, connected: up, projectRegistry, workspaceChanged, listingChanged }: Change,
) {
  if (up !== undefined) {
    // Told again what it already knows (every view that asks to follow hears it): nothing to read.
    if (up === connected.has(teamId)) return
    if (up) connected.add(teamId)
    else connected.delete(teamId)
    for (const changed of watchers) changed()
  }
  if (sessionId === null && !projectRegistry && up !== false)
    void client.invalidateQueries({ queryKey: ['provider-connections', teamId] })
  if (projectRegistry || (sessionId === null && up !== false)) {
    void client.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
    void client.invalidateQueries({ queryKey: ['project-action-settings', teamId] })
  }
  if (projectRegistry) return
  if (listingChanged || workspaceChanged || sessionId === null) {
    refreshListing(client, teamId)
  }
  if (workspaceChanged || (sessionId === null && up !== false)) {
    void client.invalidateQueries({
      queryKey:
        sessionId === null
          ? ['project-workspace', teamId]
          : ['project-workspace', teamId, sessionId],
      // An attachment owns an independent receipt polling lifecycle.
      predicate: ({ queryKey }) => queryKey[3] !== 'attachment-import',
    })
  }
  void client.invalidateQueries({
    queryKey: [...queryKeys.team(teamId), 'channel'],
    predicate: ({ queryKey, state }) =>
      sessionId === null ||
      queryKey.at(-1) === sessionId ||
      (state.data as Cached)?.agents?.some((agent) => agent.sessionId === sessionId) === true,
  })
}

let listening = false

/** Follows a team's changes while workspace panes use them. */
export function useAgentChanges(teamId: string) {
  const client = useQueryClient()

  useEffect(() => {
    if (!teamId) return
    if (!listening) {
      listening = true
      window.api.onAgentChanges((change) => applyChange(client, change))
    }
    const release = window.api.agentFollowChanges(teamId)

    if (typeof release === 'function') return release
  }, [client, teamId])
}
