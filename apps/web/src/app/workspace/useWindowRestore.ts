import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'

import { workMode, setWorkMode } from './code/workMode'
import { api } from '../../api'
import { isConversationUnavailable } from '../../api/errors'
import { useStableCallback } from '../../hooks/useStableCallback'

import {
  applyPaneSurface,
  openHomeOnLaunch,
  createWindowSurfaceReporter,
  restoredPaneBucketKeys,
  restoredPaneSeed,
  restoredWindowSurface,
  paneIdsOf,
  windowSurfaceOf,
} from './store/windowSurfaceSync'
import { hydrateWorkspaceState } from './store/workspaceStorePersistence'

import type { SplitLayout } from './splitLayout'
import type { WorkspaceState } from './store/workspaceState'
import type { WorkspaceStore } from './store/workspaceStore'
import type { PaneSurface } from '../../api/window-shell'

const RETRY_MS = 5000

type Args = {
  layout: SplitLayout
  setLayout: (layout: SplitLayout) => void
  activeId: string
  setActiveId: (id: string) => void
  stores: Map<string, WorkspaceStore>
  seeds: Map<string, WorkspaceState>
  /** Closes a pane the way its close button does. */
  close: (id: string) => void
}

/**
 * A relaunch reopens the window as it was left: its split panes, the focused
 * one, and what each pane showed with its dock. From then on every change is
 * reported to the main process, which saves it with the window.
 */
export function useWindowRestore({
  layout,
  setLayout,
  activeId,
  setActiveId,
  stores,
  seeds,
  close,
}: Args) {
  const [restored, setRestored] = useState(false)
  // Only a split pane closes: the window's last one stays, showing why the chat is gone.
  const closeGone = useStableCallback((id: string) => {
    if (paneIdsOf(layout).length > 1 && paneIdsOf(layout).includes(id)) close(id)
  })
  const [storesVersion, setStoresVersion] = useState(0)
  const [report] = useState(() => createWindowSurfaceReporter(api))
  const [handle] = useState(() => {
    const pending = new Map<string, PaneSurface>()
    // Restored panes whose conversation the backend has not answered for yet.
    const unconfirmed = new Set<string>()
    const bump = () => setStoresVersion((version) => version + 1)
    /** Shows a restored pane's saved surface once its store exists. */
    const fill = (id: string, store: WorkspaceStore) => {
      const surface = pending.get(id)

      if (!surface) return
      pending.delete(id)
      applyPaneSurface(store, surface)
    }

    return {
      pending,
      unconfirmed,
      bump,
      /** Each pane's store as it mounts; a restored pane gets its saved surface. */
      fill,
      register(id: string, store: WorkspaceStore) {
        stores.set(id, store)
        fill(id, store)
        bump()

        return () => {
          stores.delete(id)
          bump()
        }
      },
    }
  })

  useEffect(() => {
    let stopped = false
    let stopHome = () => {}
    // Only a conversation the backend says is gone or forbidden is skipped. An
    // outage at launch is retried, and nothing is saved until it is answered.
    const check = (id: string, pane: PaneSurface & { sessionId: string }) => {
      handle.unconfirmed.add(id)
      const settle = () => {
        handle.unconfirmed.delete(id)
        handle.bump()
      }

      api
        .agentGetConversation(pane.sessionId, pane.teamId ?? undefined, {
          messages: 'omit',
          runtimeState: 'omit',
        })
        .then(() => {
          if (stopped) return
          const store = stores.get(id)

          // An open that failed during the outage left the pane blank; show it now.
          if (store) applyPaneSurface(store, pane)
          settle()
        })
        .catch((error: unknown) => {
          if (stopped) return
          if (stores.has(id) && !isConversationUnavailable(error)) {
            setTimeout(() => !stopped && check(id, pane), RETRY_MS)

            return
          }
          if (stores.has(id)) closeGone(id)
          settle()
        })
    }

    void api
      .takeWindowSurface()
      .catch(() => null)
      .then((saved) => {
        if (stopped) return
        if (saved) {
          const surface = restoredWindowSurface(saved, 'primary')

          const first = stores.get('primary')
          const loaded = first?.getState() ?? hydrateWorkspaceState()

          for (const [id, pane] of Object.entries(surface.panes)) {
            // Restore the primary pane after resolving the current team and any explicit navigation.
            if (id === 'primary') continue
            handle.pending.set(id, pane)
            if (pane.sessionId) check(id, { ...pane, sessionId: pane.sessionId })
            // The first pane loaded every dock; each split pane takes its own over.
            seeds.set(id, restoredPaneSeed(pane, loaded))
            first?.actions.releaseBuckets(restoredPaneBucketKeys(pane))
          }
          // Focus first: a pane that opens its chat while focused takes the keyboard.
          flushSync(() => {
            setLayout(surface.layout)
            setActiveId(surface.activeId)
          })
          for (const [id, store] of stores) handle.fill(id, store)
        }
        const primary = stores.get('primary')

        if (primary)
          stopHome = openHomeOnLaunch(primary, (teamId) => {
            const last = workMode(teamId, 'primary')

            if (last.mode === 'flow' && last.page) return false
            const sessionId = last[last.mode]

            if (!sessionId) {
              if (
                last.mode === 'code' &&
                last.draftId &&
                last.drafts.some((row) => row.id === last.draftId)
              ) {
                primary.actions.selectSession(null, {
                  teamId,
                  draftSurface: 'code:' + last.draftId,
                })

                return true
              }

              return false
            }
            const previous = primary.getState()
            const restore = () => {
              if (stopped || primary.getState().teamScope?.teamId !== teamId) return
              const current = primary.getState()

              if (
                current.sessionId ||
                current.mainPageOpen ||
                current.newChatRequest !== previous.newChatRequest ||
                workMode(teamId, 'primary') !== last
              )
                return
              handle.unconfirmed.add('primary')
              void api
                .agentGetConversation(sessionId, teamId, { messages: 'omit', runtimeState: 'omit' })
                .then((task) => {
                  if (stopped) return
                  const next = primary.getState()

                  if (
                    !next.sessionId &&
                    !next.mainPageOpen &&
                    next.teamScope?.teamId === teamId &&
                    next.newChatRequest === previous.newChatRequest &&
                    workMode(teamId, 'primary') === last
                  )
                    primary.actions.selectSession(sessionId, {
                      teamId,
                      readOnly: task.readOnly === true,
                    })
                })
                .catch((error) => {
                  if (stopped || workMode(teamId, 'primary') !== last) return
                  if (!isConversationUnavailable(error)) {
                    setTimeout(restore, RETRY_MS)

                    return
                  }
                  setWorkMode(teamId, 'primary', { [last.mode]: null })
                  if (last.mode === 'flow') openHomeOnLaunch(primary)
                })
                .finally(() => {
                  handle.unconfirmed.delete('primary')
                  if (!stopped) handle.bump()
                })
            }

            restore()

            return true
          })
        setRestored(true)
      })

    return () => {
      stopped = true
      stopHome()
    }
  }, [closeGone, handle, seeds, setActiveId, setLayout, stores])

  useEffect(() => {
    if (!restored) return
    const sync = () => {
      const surface = windowSurfaceOf(layout, activeId, stores)

      const waiting = paneIdsOf(layout).some((id) => handle.unconfirmed.has(id))

      if (surface && !waiting) report(surface)
    }
    const stops = [...stores.values()].map((store) => store.subscribe(sync))

    sync()

    return () => {
      for (const stop of stops) stop()
    }
  }, [restored, layout, activeId, storesVersion, stores, handle, report])

  return handle
}
