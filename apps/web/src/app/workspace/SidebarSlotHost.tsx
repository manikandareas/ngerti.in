import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { pageLocationForTab } from '../workspaceTabFactory'

import { WorkspacePaneContext } from './WorkspacePaneContext'
import { WorkspaceSidebarPanel } from './WorkspaceSidebarPanel'

import type { SidebarSlot } from './sidebarSlot'
import type { WorkspaceController } from './useWorkspaceController'
import type { WorkspacePaneValue } from './WorkspacePaneContext'
import type { UserInfo } from '../../types'

/** Renders whatever sidebar the active pane handed over; only this re-renders on a hand-off. */
export function SidebarSlotHost({ slot }: { slot: SidebarSlot }) {
  return <>{useSyncExternalStore(slot.subscribe, slot.current, slot.current)}</>
}

/**
 * Hands this pane's sidebar to the window's one sidebar while the pane is
 * active, with the contexts it had when it was portaled from here.
 *
 * Memoized on only the fields `WorkspaceSidebarPanel` renders so right-panel
 * toggles (`dockOpen`, details tab) and unrelated controller updates do not
 * force a synchronous left-sidebar re-render.
 */
export function ActivePaneSidebar({
  pane,
  ws,
  user,
}: {
  pane: WorkspacePaneValue
  ws: WorkspaceController
  user: UserInfo
}) {
  const currentHref = ws.activeTab ? pageLocationForTab(ws.activeTab).href : null
  const kubeconfigContext = ws.activeTab?.kubeconfigContext ?? null
  const inDatasourceExplorer =
    ws.activeTab?.active === 'observability.datasources' &&
    Boolean(ws.activeTab.logDatasourceTarget ?? ws.activeTab.traceDatasourceTarget)
  const historyKeysLive = ws.chatShortcutsLive && !ws.sessionSearchOpen
  const connectorsOpen = ws.connectorsDialog !== null

  const node = useMemo(
    () => (
      <WorkspacePaneContext.Provider value={pane}>
        <ChatLinkMenuContext.Provider value={ws.chatLinkMenuActions}>
          <WorkspaceSidebarPanel ws={ws} user={user} />
        </ChatLinkMenuContext.Provider>
      </WorkspacePaneContext.Provider>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ws` is a fresh object every render; track only what WorkspaceSidebarPanel renders.
    [
      pane,
      user,
      ws.chatLinkMenuActions,
      ws.pendingInvitations,
      ws.sidebarCollapsed,
      ws.scope,
      ws.currentTeam,
      ws.teams,
      ws.landingCelebration,
      ws.grafanaInstance,
      ws.sidebarRepositoryNav,
      ws.canGoBack,
      ws.canGoForward,
      ws.surfaceHistory,
      ws.surfaceHistoryIndex,
      ws.accounts,
      ws.breadcrumb,
      ws.teamSegment,
      ws.sidebarBack,
      ws.rootIntegrations,
      ws.identitySegment,
      ws.selectedSessionId,
      ws.mainPageTab,
      ws.sidebarActive,
      ws.workspaceDockExpanded,
      historyKeysLive,
      connectorsOpen,
      currentHref,
      kubeconfigContext,
      inDatasourceExplorer,
    ],
  )

  useLayoutEffect(() => {
    pane.sidebar.show(node)
  }, [pane.sidebar, node])
  useLayoutEffect(() => () => pane.sidebar.release(), [pane.sidebar])

  return null
}
