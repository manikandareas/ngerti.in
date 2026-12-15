import { useEffect } from 'react'

import { api } from '../../../api'
import { usePushed } from '../../channels/agentChanges'

import { syncQueued } from './queuedAutoSend'

import type { PanelCtx } from './ctx'

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false

    return true
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)

  if (keys.length !== Object.keys(right).length) return false
  for (const key of keys) {
    if (!Object.hasOwn(right, key) || !sameValue(left[key], right[key])) return false
  }

  return true
}

/**
 * Read the server queue whenever a tab comes into view or its turn ends, so
 * the strip drops what the server dropped or another device took back, and
 * shows what still waits after a restart.
 */
export function useQueueSync({
  activeTab,
  setTabs,
  teamId,
  visible,
}: Pick<PanelCtx, 'activeTab' | 'setTabs' | 'teamId' | 'visible'>) {
  const tabId = activeTab?.id
  const sessionId = activeTab?.unsaved ? undefined : activeTab?.sessionId
  const streaming = activeTab?.streaming ?? false
  const hasQueued = Boolean(activeTab?.queued?.length)
  const code = Boolean(activeTab?.workspace?.projectId)
  const livePush = usePushed(teamId ?? '')
  const intervalMs = code ? (streaming || hasQueued || !livePush ? 4_000 : 20_000) : 0

  useEffect(() => {
    if (!visible || !tabId || !sessionId || (streaming && !code)) return
    let current = true
    let pending = false
    let refreshRequested = false
    const update = () => {
      if (!current || document.hidden) return
      if (pending) {
        refreshRequested = true

        return
      }
      pending = true
      refreshRequested = false

      void api
        .agentListQueue(sessionId, teamId)
        .then(({ messages, control }) => {
          if (!current || refreshRequested) return
          setTabs((tabs) => {
            let changed = false
            const next = tabs.map((tab) => {
              if (tab.id !== tabId || tab.sessionId !== sessionId) return tab
              const synced = syncQueued(tab, messages)

              if (
                sameValue(tab.queueControl, control) &&
                sameValue(tab.queued ?? [], synced.queued ?? [])
              )
                return tab

              changed = true

              return { ...synced, queueControl: control }
            })

            return changed ? next : tabs
          })
        })
        .catch(() => undefined)
        .finally(() => {
          pending = false
          if (refreshRequested) update()
        })
    }

    update()
    // A slow poll may finish normally. Explicit changes require a fresh read after it.
    const poll = () => {
      if (!pending) update()
    }
    const timer = intervalMs ? window.setInterval(poll, intervalMs) : undefined
    const refresh = (event: Event) => {
      if ((event as CustomEvent).detail === sessionId) update()
    }

    window.addEventListener('ngertiin:queue-change', refresh)
    document.addEventListener('visibilitychange', update)

    return () => {
      current = false
      window.clearInterval(timer)
      window.removeEventListener('ngertiin:queue-change', refresh)
      document.removeEventListener('visibilitychange', update)
    }
  }, [visible, tabId, sessionId, streaming, setTabs, teamId, code, intervalMs])
}
