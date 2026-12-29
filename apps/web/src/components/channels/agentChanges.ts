// The backend's push of which conversations changed (#3523): a Bot chat on screen reads
// again as soon as it changes, instead of on a 4 s poll.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'

import { queryKeys } from '../../lib/query/keys.ts'
import { refreshQuery } from '../../lib/query/refreshQuery.ts'

import type { QueryClient } from '@tanstack/react-query'

type Change = {
  teamId: string
  sessionId: string | null
  connected?: boolean
  revision?: string
  projectRegistry?: true
  workspaceChanged?: true
  listingChanged?: true
  workOnly?: true
  listingOnly?: true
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

type Cached =
  | {
      detail?: { transcriptUpdatedAt?: string }
      agents?: { sessionId: string }[]
      revision?: string
    }
  | undefined

type Post = { id: string }
type Transcript = { detail?: { messages?: Post[]; pendingPosts?: Post[] } }

// A push can start reading the accepted post before the HTTP receipt arrives.
// Give that read a chance to land. A slow or unrelated read must not strand
// the optimistic message or block another send.
export async function refreshSentPost(
  client: QueryClient,
  teamId: string,
  channelId: string,
  postId: string,
  refresh: () => void,
) {
  const queryKey = queryKeys.channel(teamId, channelId)
  const query = client.getQueryCache().find({ queryKey, exact: true })

  if (query?.state.fetchStatus === 'fetching' && query.promise) {
    const pending = query.promise

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 240)
      const finish = () => {
        clearTimeout(timer)
        resolve()
      }

      void pending.then(finish, finish)
    })
  }
  const detail = client.getQueryData<Transcript>(queryKey)?.detail
  const sent = (post: Post) => post.id === postId

  if (!detail?.messages?.some(sent) && !detail?.pendingPosts?.some(sent)) refresh()
}

// A proxy can keep the old event stream open during a server restart. A
// committed post should be followed by a change. If it isn't, repair just the
// open chat and its work until the stream reconnects. Coalesce rapid posts.
const lastHint = new WeakMap<object, number>()
const repairs = new WeakMap<object, ReturnType<typeof setTimeout>>()

export function expectChatChange(
  client: QueryClient,
  teamId: string,
  channelId: string,
  sentAt: number,
) {
  const cache = client.getQueryCache()
  const key = queryKeys.linkedWork(teamId, channelId)
  const work = cache.find({ queryKey: key, exact: true })

  if (!work || !work.isActive() || repairs.has(work) || (lastHint.get(work) ?? 0) >= sentAt) return
  const schedule = (ms: number) => {
    repairs.set(
      work,
      setTimeout(() => {
        repairs.delete(work)
        if (
          !work.isActive() ||
          cache.find({ queryKey: key, exact: true }) !== work ||
          (lastHint.get(work) ?? 0) >= sentAt
        )
          return
        refreshQuery(client, key, 120)
        refreshQuery(client, queryKeys.channel(teamId, channelId), 80)
        if (pushed(teamId) && ms < 3000) schedule(ms * 2)
      }, ms),
    )
  }

  schedule(650)
}

/**
 * One change: that chat reads again, and so does every chat that has it as a member, which shows
 * its name and face (renaming a Bot renames its chat). The stream coming up or going down reads
 * every chat of the team again, which also starts or stops its poll.
 */
export function applyChange(
  client: QueryClient,
  {
    teamId,
    sessionId,
    connected: up,
    revision,
    projectRegistry,
    workspaceChanged,
    listingChanged,
    listingOnly,
    workOnly,
  }: Change,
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
    refreshQuery(client, queryKeys.agentSessions(teamId), 240)
  }
  // Read receipts affect unread counts only. The chat, Bot and work stay put.
  if (listingOnly) return
  // The first link changes the origin. Later changes can come from either
  // the Task (including a question or report) or the chat itself.
  for (const query of client
    .getQueryCache()
    .findAll({ queryKey: [...queryKeys.team(teamId), 'linked-work'] })) {
    const pages = (query.state.data as { pages?: { items: { sessionId: string }[] }[] } | undefined)
      ?.pages

    if (
      sessionId === null ||
      query.queryKey[3] === sessionId ||
      pages?.some((page) => page.items.some((item) => item.sessionId === sessionId))
    ) {
      if (sessionId && query.queryKey[3] === sessionId) lastHint.set(query, Date.now())
      refreshQuery(client, query.queryKey, 120)
    }
  }
  if (workOnly) return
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
  for (const query of client.getQueryCache().findAll({
    queryKey: [...queryKeys.team(teamId), 'channel'],
    predicate: ({ queryKey, state }) =>
      sessionId === null ||
      queryKey.at(-1) === sessionId ||
      (state.data as Cached)?.agents?.some((agent) => agent.sessionId === sessionId) === true,
  })) {
    const cached = query.state.data as Cached

    // The backend already reports the transcript timestamp. A newer one
    // lets loadChannel go straight to the full window without a probe.
    if (
      revision &&
      query.queryKey.at(-1) === sessionId &&
      query.isActive() &&
      cached?.revision &&
      cached.detail?.transcriptUpdatedAt &&
      revision > cached.detail.transcriptUpdatedAt
    )
      client.setQueryData(query.queryKey, { ...cached, revision: '' })
    refreshQuery(client, query.queryKey, 80)
  }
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
