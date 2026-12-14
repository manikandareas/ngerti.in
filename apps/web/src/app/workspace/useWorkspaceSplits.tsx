import { useCallback, useEffect, useState } from 'react'
import { isMac } from '../../lib/platform'
import { readLocalStorage, writeLocalStorage } from '../localStorage'
import { useOpenInApp } from './openInApp'
import { closeOtherPanes, handOverPane } from './paneClose'
import { createSidebarSlot } from './sidebarSlot'
import {
  dropPane,
  focusPaneState,
  isSplitShortcut,
  paneRects,
  paneShowingSession,
  removePane,
} from './splitLayout'
import {
  createWorkspaceState,
  selectAllResidentTabs,
  selectScope,
  teamScopeOf,
} from './store/workspaceState'
import { usePaneDropPreview } from './usePaneDropPreview'
import { usePaneFocusTracking } from './usePaneFocusTracking'
import { useWindowRestore } from './useWindowRestore'
import type { DropZone, SplitLayout } from './splitLayout'
import type { WorkspaceState } from './store/workspaceState'
import type { WorkspaceStore } from './store/workspaceStore'
import type { WorkspaceProps } from './workspaceProps'
import type { ComponentType, SetStateAction } from 'react'

export function useWorkspaceSplits({
  Pane,
  onLogout,
  ...props
}: WorkspaceProps & { Pane: ComponentType<WorkspaceProps> }) {
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(
    () => readLocalStorage('ngertiin.sidebarCollapsed') === '1',
  )
  const [narrowWeb, setNarrowWeb] = useState(
    () =>
      document.documentElement.classList.contains('web-shell') &&
      window.matchMedia('(max-width: 767px)').matches,
  )
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarCollapsed = narrowWeb ? !drawerOpen : desktopSidebarCollapsed
  const toggleSidebarCollapsed = useCallback(() => {
    if (narrowWeb) setDrawerOpen((value) => !value)
    else setDesktopSidebarCollapsed((value) => !value)
  }, [narrowWeb])

  useEffect(() => {
    if (!document.documentElement.classList.contains('web-shell')) return
    const query = window.matchMedia('(max-width: 767px)')
    const change = () => {
      setNarrowWeb(query.matches)
      setDrawerOpen(false)
    }

    query.addEventListener('change', change)

    return () => query.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    writeLocalStorage('ngertiin.sidebarCollapsed', desktopSidebarCollapsed ? '1' : '0')
  }, [desktopSidebarCollapsed])

  const [layout, setLayout] = useState<SplitLayout>({ id: 'primary' })
  const { placed, gliding, onPreview } = usePaneDropPreview(layout)
  const [{ activeId, sessionSearchOpen }, setWindowState] = useState({
    activeId: 'primary',
    sessionSearchOpen: false,
  })
  const setActiveId = useCallback((id: string) => {
    setWindowState((previous) => focusPaneState(previous, id))
  }, [])
  const setSessionSearchOpen = useCallback((open: SetStateAction<boolean>) => {
    setWindowState((previous) => ({
      ...previous,
      sessionSearchOpen: typeof open === 'function' ? open(previous.sessionSearchOpen) : open,
    }))
  }, [])
  const [sidebar] = useState(createSidebarSlot)
  const [focusSurfaces] = useState(() => new Map<string, string>())
  const [stores] = useState(() => new Map<string, WorkspaceStore>())
  const [seeds] = useState(() => new Map<string, WorkspaceState>())
  const [registrations] = useState(() => new Map<string, (store: WorkspaceStore) => () => void>())
  const focusSession = useCallback(
    (sessionId: string, teamId?: string) => {
      const id = paneShowingSession(
        [activeId, ...stores.keys()],
        (pane) => {
          const state = stores.get(pane)?.getState()

          if (!state || state.mainPageOpen) return

          return { sessionId: state.sessionId, teamId: selectScope(state)?.teamId }
        },
        sessionId,
        teamId,
      )

      if (!id) return false
      focusSurfaces.set(id, 'session')
      setActiveId(id)

      return true
    },
    [activeId, focusSurfaces, stores, setActiveId],
  )
  const split = useCallback(
    (
      side: Exclude<DropZone, 'center'>,
      from = activeId,
      seed?: { sessionId: string; teamId?: string },
    ) => {
      const current = stores.get(from)?.getState()

      if (!current?.teamsKnown || !current.teamScope) return null
      const id = crypto.randomUUID()
      const teamScope =
        seed?.teamId && seed.teamId !== current.teamScope.teamId
          ? teamScopeOf(seed.teamId)
          : current.teamScope

      seeds.set(id, {
        ...createWorkspaceState(),
        teamScope,
        teamsKnown: true,
        sessionId: seed?.sessionId ?? null,
      })
      setLayout((value) => dropPane(value, from, id, side))
      setActiveId(id)

      return id
    },
    [activeId, seeds, stores, setActiveId],
  )
  // ⌘-click on a session link: focus it where it is already open, else split it
  // off beside the pane the click came from. Never retarget another pane.
  const openSessionBeside = useCallback(
    (source: string, sessionId: string, teamId?: string) => {
      if (focusSession(sessionId, teamId)) return true
      const pane = split('right', source, { sessionId, teamId })

      if (!pane) return false
      focusSurfaces.set(pane, 'session')

      return true
    },
    [focusSession, focusSurfaces, split],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSplitShortcut(event, isMac)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) split(event.shiftKey ? 'bottom' : 'right')
    }

    window.addEventListener('keydown', onKeyDown, true)

    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [split])

  const registerLinkOpener = useOpenInApp(activeId)

  usePaneFocusTracking(focusSurfaces, setActiveId)

  const rects = paneRects(layout)
  const multiple = rects.length > 1

  const forget = (id: string) => {
    focusSurfaces.delete(id)
    seeds.delete(id)
    registrations.delete(id)
  }
  const close = (id: string) => {
    const next = removePane(layout, id)

    const store = stores.get(id)

    // Keep the app usable when closing the final session: return to a blank chat.
    if (!next) {
      store?.actions.selectSession(null)
      store?.actions.setDockOpen(false)

      return
    }

    const heir = activeId === id ? paneRects(next)[0].id : activeId

    if (store) handOverPane(store, stores.get(heir))
    setLayout(next)
    if (activeId === id) setActiveId(heir)
    forget(id)
  }
  // A window shows one team: switching it collapses the split back to the pane that switched.
  const keepOnly = (keep: string) => {
    for (const id of closeOtherPanes(layout, keep, stores)) forget(id)
    setLayout({ id: keep })
    setActiveId(keep)
  }

  const win = useWindowRestore({ layout, setLayout, activeId, setActiveId, stores, seeds, close })

  const handleLogout = useCallback(async () => {
    // Other panes stay mounted until logout completes; release their terminals too.
    for (const store of stores.values()) {
      for (const tab of selectAllResidentTabs(store.getState())) {
        if (tab.sshTerminal) store.actions.closeTab(tab.id)
      }
    }
    await onLogout()
  }, [onLogout, stores])

  return {
    Pane,
    props,
    narrowWeb,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    setLayout,
    placed,
    gliding,
    onPreview,
    activeId,
    sessionSearchOpen,
    setActiveId,
    setSessionSearchOpen,
    sidebar,
    focusSurfaces,
    stores,
    seeds,
    registrations,
    focusSession,
    split,
    openSessionBeside,
    registerLinkOpener,
    rects,
    multiple,
    close,
    keepOnly,
    win,
    handleLogout,
  }
}
