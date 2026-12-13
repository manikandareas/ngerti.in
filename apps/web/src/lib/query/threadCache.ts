import type { Query, QueryClient } from '@tanstack/react-query'

export const WARM_THREAD_LIMIT = 5
export const WARM_THREAD_BYTES = 12 * 1024 * 1024
export const WARM_THREAD_TTL_MS = 5 * 60_000

/** A conservative payload estimate, not process heap accounting. Cache it per immutable snapshot. */
const sizes = new WeakMap<object, number>()

export function threadPayloadBytes(value: object): number {
  const cached = sizes.get(value)

  if (cached !== undefined) return cached
  let bytes = 0
  const seen = new WeakSet<object>()
  // Count the retained payload without allocating another full JSON string.
  const visit = (entry: unknown, depth = 0) => {
    if (bytes > WARM_THREAD_BYTES) return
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
        if (bytes > WARM_THREAD_BYTES) break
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

/** Query observers own active data; only inactive snapshots are evictable. */
export function installThreadCacheBudget(client: QueryClient): void {
  const cache = client.getQueryCache()
  const used = new WeakMap<Query, number>()
  let recency = 0
  let scheduled = false

  cache.subscribe((event) => {
    if (!isThread(event.query)) return
    if (
      event.type === 'added' ||
      event.type === 'observerAdded' ||
      event.type === 'observerRemoved' ||
      (event.type === 'updated' && event.action.type === 'success')
    )
      used.set(event.query, ++recency)
    if (scheduled || event.type === 'removed') return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      const inactive = cache
        .getAll()
        .filter(
          (query) =>
            isThread(query) &&
            query.getObserversCount() === 0 &&
            query.state.fetchStatus === 'idle',
        )
        .sort((a, b) => (used.get(b) ?? 0) - (used.get(a) ?? 0))
      let bytes = 0
      let count = 0

      for (const query of inactive) {
        const size =
          query.state.data && typeof query.state.data === 'object'
            ? threadPayloadBytes(query.state.data)
            : 0

        if (count >= WARM_THREAD_LIMIT || bytes + size > WARM_THREAD_BYTES) cache.remove(query)
        else {
          count++
          bytes += size
        }
      }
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
