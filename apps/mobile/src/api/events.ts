import { hashKey } from '@tanstack/react-query'

import { abortableSleep } from '../../../web/shared/agent-stream-recovery.ts'

import { ApiError } from './client'
import { keys } from './queries'
import { sseEvents } from './sse'

import type { Api } from './client'
import type { Server } from './servers'
import type { QueryClient, QueryKey } from '@tanstack/react-query'

const SILENCE_MS = 15_000
const RETRY_MIN_MS = 500
const RETRY_MAX_MS = 30_000
const MERGE_MS = 200

type Preview = { botId: string; id: string; text: string; posted: boolean }
type PreviewHandler = (server: string, team: string, id: string, reply: Preview) => void
export const previewHandlers = new Set<PreviewHandler>()

export type TeamEvent =
  /** The stream opened. What changed before that is unknown. */
  | { connected: true }
  | { sessionId: string; replyPreview: Preview }
  | {
      sessionId: string
      listingChanged?: true
      workspaceChanged?: true
      workOnly?: true
      listingOnly?: true
      revision?: string
    }
  /** Without a card, the board itself changed. */
  | { boardChanged: true; boardId: string; cardId?: string }
  | { projectRegistry: true }

function teamEvent(value: unknown): TeamEvent | null {
  if (!value || typeof value !== 'object') return null

  const event = value as Record<string, unknown>
  const { sessionId, boardId, cardId } = event

  if (event.projectRegistry === true) return { projectRegistry: true }
  if (event.boardChanged === true && typeof boardId === 'string')
    return { boardChanged: true, boardId, ...(typeof cardId === 'string' ? { cardId } : {}) }
  if (typeof sessionId !== 'string') return null

  if ('replyPreview' in event) {
    if (!event.replyPreview || typeof event.replyPreview !== 'object') return null
    const { botId, id, text, posted } = event.replyPreview as Record<string, unknown>

    if (
      typeof botId !== 'string' ||
      typeof id !== 'string' ||
      typeof text !== 'string' ||
      text.length > 2000
    )
      return null

    return { sessionId, replyPreview: { botId, id, text, posted: posted === true } }
  }

  return {
    sessionId,
    ...(event.workOnly === true ? { workOnly: true } : {}),
    ...(event.listingOnly === true ? { listingOnly: true } : {}),
    ...(typeof event.revision === 'string' && event.revision ? { revision: event.revision } : {}),
    ...(event.listingChanged === true ? { listingChanged: true } : {}),
    ...(event.workspaceChanged === true ? { workspaceChanged: true } : {}),
  }
}

// Signed out, no longer a member, or a server without this stream.
const isRefusal = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status)

/** Follows a team until `signal` ends it, or the server says this person may not. */
export async function watchTeam(
  api: Api,
  teamId: string,
  onEvent: (event: TeamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let retryMs = RETRY_MIN_MS

  while (!signal.aborted) {
    const silent = new AbortController()
    const wait = () => setTimeout(() => silent.abort(), SILENCE_MS)
    let timer = wait()
    let openedAt = Infinity

    try {
      const { body } = await api.raw(`/teams/${encodeURIComponent(teamId)}/agent-changes`, {
        headers: { Accept: 'text/event-stream' },
        signal: AbortSignal.any([signal, silent.signal]),
      })

      signal.throwIfAborted()
      if (!body) throw new Error('The change stream has no body')
      openedAt = Date.now()
      onEvent({ connected: true })
      // Heartbeats are not events, so silence is counted in bytes.
      for await (const value of sseEvents(body, () => {
        clearTimeout(timer)
        timer = wait()
      })) {
        const event = teamEvent(value)

        signal.throwIfAborted()
        if (!event) continue
        retryMs = RETRY_MIN_MS
        onEvent(event)
      }
    } catch (error) {
      if (isRefusal(error)) return
    } finally {
      clearTimeout(timer)
    }
    if (Date.now() - openedAt >= SILENCE_MS) retryMs = RETRY_MIN_MS
    await abortableSleep(retryMs, signal).catch(() => undefined)
    retryMs = Math.min(RETRY_MAX_MS, retryMs * 2)
  }
}

/** What to read again after an event. */
export function queriesFor(
  event: TeamEvent,
  { id, teamId }: Pick<Server, 'id' | 'teamId'>,
): QueryKey[] {
  if ('connected' in event) return [[id]]
  if ('projectRegistry' in event) return [keys.projects(id, teamId)]
  if ('boardChanged' in event)
    return [keys.board(id, event.boardId), ...(event.cardId ? [] : [keys.boards(id, teamId)])]

  if ('replyPreview' in event) return []
  if (event.workOnly) return [keys.work(id, teamId, event.sessionId)]
  if (event.listingOnly) return [keys.conversations(id, teamId)]

  return [
    keys.conversations(id, teamId),
    keys.conversation(id, event.sessionId),
    keys.permissions(id, event.sessionId),
    // Asking and answering change the listing; a line of a reply does not.
    ...(event.listingChanged ? [keys.decisions(id, teamId)] : []),
  ]
}

/** Turns a burst of changes into one refetch per query. */
export function mergeRefetches(client: QueryClient) {
  const changed = new Map<string, QueryKey>()
  let timer: ReturnType<typeof setTimeout> | undefined

  const add = (queries: readonly QueryKey[]) => {
    for (const queryKey of queries) changed.set(hashKey(queryKey), queryKey)
    if (changed.size > 0) timer ??= setTimeout(flush, MERGE_MS)
  }

  function flush() {
    const queries = [...changed.values()]
    // A read under way may predate the change. Cancelling it would starve a list in a busy
    // turn, so it lands first and is then read again.
    const reading = queries.flatMap((queryKey) =>
      client.getQueryCache().findAll({ queryKey, fetchStatus: 'fetching' }),
    )

    timer = undefined
    changed.clear()
    for (const queryKey of queries) void client.invalidateQueries({ queryKey, fetchStatus: 'idle' })
    add(reading.map((query) => query.queryKey))
  }

  return {
    add,
    stop() {
      clearTimeout(timer)
      timer = undefined
      changed.clear()
    },
  }
}
