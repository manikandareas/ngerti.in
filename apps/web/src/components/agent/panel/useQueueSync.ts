import { useEffect } from 'react'

import { api } from '../../../api'

import { syncQueued } from './queuedAutoSend'

import type { PanelCtx } from './ctx'

/**
 * Read the server queue whenever a tab comes into view or its turn ends, so
 * the strip drops what the server dropped or another device took back, and
 * shows what still waits after a restart.
 */
export function useQueueSync({
  activeTab,
  setTabs,
  teamId,
}: Pick<PanelCtx, 'activeTab' | 'setTabs' | 'teamId'>) {
  const tabId = activeTab?.id
  const sessionId = activeTab?.unsaved ? undefined : activeTab?.sessionId
  const streaming = activeTab?.streaming ?? false

  const code = Boolean(activeTab?.workspace?.projectId)

  useEffect(() => {
    if (!tabId || !sessionId || (streaming && !code)) return
    let current = true
    let sequence = 0
    const update = () => {
      if (document.hidden) return
      const request = ++sequence

      void api
        .agentListQueue(sessionId, teamId)
        .then(({ messages, control }) => {
          if (!current || request !== sequence) return
          setTabs((tabs) =>
            tabs.map((tab) => {
              if (tab.id !== tabId || tab.sessionId !== sessionId) return tab
              const synced = syncQueued(tab, messages)

              if (
                JSON.stringify(tab.queueControl) === JSON.stringify(control) &&
                JSON.stringify(tab.queued ?? []) === JSON.stringify(synced.queued ?? [])
              )
                return tab

              return { ...synced, queueControl: control }
            }),
          )
        })
        .catch(() => {})
    }

    update()
    const timer = code ? window.setInterval(update, 4000) : undefined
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
  }, [tabId, sessionId, streaming, setTabs, teamId, code])
}
