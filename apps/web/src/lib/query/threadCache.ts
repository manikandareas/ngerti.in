import type { Query, QueryClient } from '@tanstack/react-query'

export const WARM_THREAD_LIMIT = 5
export const WARM_THREAD_BYTES = 12 * 1024 * 1024
export const WARM_THREAD_TTL_MS = 5 * 60_000
export const WARM_WORKSPACE_LIMIT = 24
export const WARM_WORKSPACE_BYTES = 16 * 1024 * 1024

/** A conservative payload estimate, not process heap accounting. Cache it per immutable snapshot. */
const sizes = new WeakMap<object, number>()

export function threadPayloadBytes(value: object): number {
  const cached = sizes.get(value)

  if (cached !== undefined) return cached
  let bytes = 0
  const seen = new WeakSet<object>()
  // Count the retained payload without allocating another full JSON string.
  const visit = (entry: unknown, depth = 0) => {
    if (bytes > WARM_WORKSPACE_BYTES) return
    if (typeof entry === 'string') bytes += entry.length * 2 + 8
    else if (entry && typeof entry === 'object') {
      if (seen.has(entry)) return
      if (depth > 64) {
        bytes = Infinity

        return
      }
      seen.add(entry)
      bytes += 32
      for (const key in entry) {
        if (!Object.hasOwn(entry, key)) continue
        bytes += key.length * 2 + 8
        visit((entry as Record<string, unknown>)[key], depth + 1)
        if (bytes > WARM_WORKSPACE_BYTES) break
      }
    } else bytes += 8
  }

  visit(value)
  sizes.set(value, bytes)

  return bytes
}

function isThread(query: Query): boolean {
  return (
    query.queryKey[0] === 'team' &&
    (query.queryKey[2] === 'channel' || query.queryKey[2] === 'task-window')
  )
}

function isWorkspaceArtifact(query: Query): boolean {
  if (query.queryKey[0] !== 'project-workspace') return false
  const kind = query.queryKey[query.queryKey[3] === 'binding' ? 5 : 4]

  return kind === 'file' || kind === 'patch'
}

function trimBucket(
  cache: ReturnType<QueryClient['getQueryCache']>,
  used: WeakMap<Query, number>,
  match: (query: Query) => boolean,
  limit: number,
  maxBytes: number,
) {
  const inactive = cache
    .getAll()
    .filter(
      (query) =>
        match(query) && query.getObserversCount() === 0 && query.state.fetchStatus === 'idle',
    )
    .sort((a, b) => (used.get(b) ?? 0) - (used.get(a) ?? 0))
  let bytes = 0
  let count = 0

  for (const query of inactive) {
    const size =
      query.state.data && typeof query.state.data === 'object'
        ? threadPayloadBytes(query.state.data)
        : 0

    if (count >= limit || bytes + size > maxBytes) cache.remove(query)
    else {
      count++
      bytes += size
    }
  }
}

/** Query observers own active data; only inactive snapshots are evictable. */
export function installThreadCacheBudget(client: QueryClient): void {
  const cache = client.getQueryCache()
  const used = new WeakMap<Query, number>()
  let recency = 0
  const pending = new Set<typeof isThread>()

  cache.subscribe((event) => {
    // Observer notifications cannot add an inactive payload. Only trim when one becomes eligible.
    if (event.type !== 'observerRemoved' && event.type !== 'updated' && event.type !== 'added')
      return
    const query: Query = event.query

    if (query.getObserversCount() || query.state.fetchStatus !== 'idle') return
    if (event.type === 'updated' && event.action.type === 'invalidate') return
    const bucket = isThread(query) ? isThread : isWorkspaceArtifact(query) ? isWorkspaceArtifact : null

    if (!bucket) return
    used.set(query, ++recency)
    if (pending.has(bucket)) return
    pending.add(bucket)
    queueMicrotask(() => {
      pending.delete(bucket)
      if (bucket === isThread) trimBucket(cache, used, bucket, WARM_THREAD_LIMIT, WARM_THREAD_BYTES)
      else trimBucket(cache, used, bucket, WARM_WORKSPACE_LIMIT, WARM_WORKSPACE_BYTES)
    })
  })
}

const ACTIVE_HISTORY_BYTES = 8 * 1024 * 1024
const ACTIVE_HISTORY_ROWS = 1000

export function historyWindowTooLarge(messages: readonly unknown[]) {
  return (
    messages.length > ACTIVE_HISTORY_ROWS || threadPayloadBytes(messages) > ACTIVE_HISTORY_BYTES
  )
}
