import {
  threadPayloadBytes,
  WARM_THREAD_BYTES,
  WARM_THREAD_LIMIT,
  WARM_THREAD_TTL_MS,
} from '../../../lib/query/threadCache.ts'
import type { Tab } from './model.ts'

/** Keep unfinished sessions alive while another chat or Home is displayed. */
export function retainBackgroundTabs(tabs: Tab[], uploadingTabIds?: ReadonlySet<string>): Tab[] {
  return tabs.filter(
    (tab) =>
      tab.streaming ||
      tab.unsaved ||
      Boolean(tab.queued?.length) ||
      Boolean(uploadingTabIds?.has(tab.id)),
  )
}

/** Keep bounded recent settled conversations warm, without evicting live work. */
// Reducers replace Tab objects; recency follows the local tab identity, not its snapshot.
const visited = new Map<string, number>()

function markVisited(id: string, at: number) {
  visited.delete(id)
  visited.set(id, at)
  if (visited.size > 100) visited.delete(visited.keys().next().value!)
}
export function retainOpenedTabs(tabs: Tab[], uploadingTabIds?: ReadonlySet<string>): Tab[] {
  const live = new Set(retainBackgroundTabs(tabs, uploadingTabIds))
  const recent = new Set<Tab>()
  const now = Date.now()
  let bytes = 0

  for (const tab of tabs.toReversed()) {
    if (live.has(tab)) continue
    const touched = visited.get(tab.id) ?? tab.openedAt ?? now

    if (!visited.has(tab.id)) markVisited(tab.id, touched)
    if (now - touched > WARM_THREAD_TTL_MS || recent.size >= WARM_THREAD_LIMIT) continue
    const size = threadPayloadBytes(tab)

    if (bytes + size > WARM_THREAD_BYTES) continue
    recent.add(tab)
    bytes += size
  }

  return tabs.filter((tab) => live.has(tab) || recent.has(tab))
}

/** Move an activated chat to the recent end without replacing its state. */
export function touchOpenedTab(tabs: Tab[], id: string): Tab[] {
  const tab = tabs.find((candidate) => candidate.id === id)

  if (!tab) return tabs
  markVisited(tab.id, Date.now())

  return [...tabs.filter((candidate) => candidate.id !== id), tab]
}

/** Buffered SSE frames retain their original clock anchor across re-attachment. */
export function eventEmittedAt(event: Record<string, unknown>, fallback = Date.now()): number {
  return typeof event.emittedAt === 'number' ? event.emittedAt : fallback
}

/** An acknowledgement must not change the positional target of live events. */
export function acceptQueuedSteer(tab: Tab, queuedId: string): Tab {
  return { ...tab, queued: (tab.queued ?? []).filter((item) => item.id !== queuedId) }
}
