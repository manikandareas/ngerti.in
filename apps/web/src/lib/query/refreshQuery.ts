import type { QueryClient, QueryKey } from '@tanstack/react-query'

// Read the first change immediately. While that read is in flight or updates
// arrive in a burst, keep one trailing read per query. Never cancel the initial
// read or let steady activity postpone refresh indefinitely.
const refreshes = new WeakMap<object, { next: number; scheduled: boolean }>()

export function refreshQuery(client: QueryClient, queryKey: QueryKey, intervalMs: number) {
  const filters = { queryKey, exact: true }
  const query = client.getQueryCache().find(filters)

  if (!query) return
  if (!query.isActive()) {
    query.invalidate()

    return
  }
  const state = refreshes.get(query) ?? { next: 0, scheduled: false }

  if (state.scheduled) return
  refreshes.set(query, state)
  const refresh = () => {
    state.scheduled = false
    if (client.getQueryCache().find(filters) !== query) return
    if (!query.isActive()) {
      query.invalidate()

      return
    }
    if (query.state.fetchStatus === 'fetching') {
      state.scheduled = true
      void client.invalidateQueries(filters, { cancelRefetch: false }).finally(schedule)

      return
    }
    state.next = Date.now() + intervalMs
    void client.invalidateQueries(filters)
  }
  const schedule = () => {
    const remaining = state.next - Date.now()

    if (remaining <= 0) refresh()
    else {
      state.scheduled = true
      setTimeout(refresh, remaining)
    }
  }

  schedule()
}
