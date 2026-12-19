import { useCallback, useRef, useSyncExternalStore } from 'react'

import { acceptRuntimeSnapshot } from './runtimeExecution.ts'

import type { RuntimeExecution } from './runtimeExecution.ts'

// The one place a session's runtime state lives. Every reader (stream frames,
// the open conversation's poll, the session list, thread status) publishes here
// and every view reads from here, so no two copies can disagree.
let snapshot: ReadonlyMap<string, RuntimeExecution> = new Map()
const listeners = new Set<() => void>()
// A runtime process never comes back: once a newer epoch has been seen, a late
// reading from an older one (with its pending requests) must not become current.
const epochs = new Map<string, { latest: string; retired: Set<string> }>()

function fromRetiredEpoch(sessionId: string, state: RuntimeExecution): boolean {
  if (!state.epoch) return false
  const seen = epochs.get(sessionId)

  if (seen?.retired.has(state.epoch)) return true
  if (!seen) epochs.set(sessionId, { latest: state.epoch, retired: new Set() })
  else if (seen.latest !== state.epoch) {
    seen.retired.add(seen.latest)
    seen.latest = state.epoch
  }

  return false
}

export function publishRuntimeStates(states: Iterable<readonly [string, RuntimeExecution]>) {
  const next = new Map(snapshot)
  let changed = false

  for (const [sessionId, reading] of states) {
    if (fromRetiredEpoch(sessionId, reading)) continue
    const current = next.get(sessionId)
    // A run's frames leave the slash commands out until they change.
    const state =
      reading.commands === undefined && current?.commands
        ? { ...reading, commands: current.commands }
        : reading
    const selected = acceptRuntimeSnapshot(current, state)

    if (selected === current) continue
    next.set(sessionId, selected)
    changed = true
  }
  if (!changed) return
  snapshot = next
  for (const listener of listeners) listener()
}

export function subscribeRuntimeStates(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function getRuntimeStates(): ReadonlyMap<string, RuntimeExecution> {
  return snapshot
}

/** For code outside render, such as a `setTabs` updater. */
export function runtimeStateOf(sessionId: string | null | undefined): RuntimeExecution | undefined {
  return sessionId ? snapshot.get(sessionId) : undefined
}

export function useAgentRuntimeStates(): ReadonlyMap<string, RuntimeExecution> {
  return useSyncExternalStore(subscribeRuntimeStates, getRuntimeStates, getRuntimeStates)
}

const EMPTY_SCOPED_STATES: ReadonlyMap<string, RuntimeExecution> = new Map()

/**
 * Subscribes only to the runtime states of `sessionIds`, returning a stable map
 * reference until one of those sessions actually changes. Avoids re-rendering a
 * panel on every stream frame from unrelated agents.
 */
export function useScopedRuntimeStates(
  sessionIds: readonly string[],
): ReadonlyMap<string, RuntimeExecution> {
  const cacheRef = useRef<{
    ids: readonly string[]
    map: ReadonlyMap<string, RuntimeExecution>
  }>({ ids: [], map: EMPTY_SCOPED_STATES })

  const getScoped = useCallback((): ReadonlyMap<string, RuntimeExecution> => {
    const prev = cacheRef.current
    const sameIds =
      prev.ids.length === sessionIds.length &&
      prev.ids.every((id, index) => id === sessionIds[index])

    if (sameIds) {
      let changed = false

      for (const id of sessionIds) {
        if (prev.map.get(id) !== snapshot.get(id)) {
          changed = true
          break
        }
      }
      if (!changed) return prev.map
    }

    const next = new Map<string, RuntimeExecution>()

    for (const id of sessionIds) {
      const state = snapshot.get(id)

      if (state !== undefined) next.set(id, state)
    }
    const result = next.size === 0 ? EMPTY_SCOPED_STATES : next

    cacheRef.current = { ids: sessionIds, map: result }

    return result
  }, [sessionIds])

  return useSyncExternalStore(subscribeRuntimeStates, getScoped, () => EMPTY_SCOPED_STATES)
}
