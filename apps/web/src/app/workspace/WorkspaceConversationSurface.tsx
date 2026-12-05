import { clsx } from 'clsx'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { usePaneId } from './WorkspacePaneContext'
import { useRegisterPaneSession } from '../../lib/chatSummaryPanel'
import { ConversationSidebarContext } from './ConversationSidebarContext'
import type { SidebarDetails } from './ConversationSidebarContext'

import { BotTaskMode } from './BotTaskMode'
import { WorkspaceDockPanels } from './WorkspaceDockPanels'
import { WorkspaceMainPage } from './WorkspaceMainPage'
import { WorkspaceSessionPane } from './WorkspaceSessionPane'

import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

/**
 * The conversation column, or the management page in its place, with the dock
 * beside either. Temporary Bot work covers the column; the dock stays usable.
 */
export function WorkspaceConversationSurface({
  ws,
  user,
}: {
  ws: WorkspaceController
  user: UserInfo
}) {
  const [taskSessionId, setTaskSessionId] = useState<string | null>(null)
  const surfaceKey = `${ws.scope?.teamId ?? ''}:${ws.selectedSessionId ?? ''}:${ws.mainPageOpen}`
  const [seededSurfaceKey, setSeededSurfaceKey] = useState(surfaceKey)

  if (seededSurfaceKey !== surfaceKey) {
    setSeededSurfaceKey(surfaceKey)
    setTaskSessionId(null)
  }
  const paneId = usePaneId()
  useRegisterPaneSession(paneId, ws.selectedSessionId)
  const taskOpen = Boolean(taskSessionId) && !ws.mainPageOpen
  const owner = ws.mainPageOpen ? null : taskOpen ? taskSessionId : ws.selectedSessionId
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const [registered, setRegistered] = useState<SidebarDetails | null>(null)
  const register = useCallback((details: SidebarDetails) => {
    setRegistered(details)
    return () => setRegistered((current) => (current === details ? null : current))
  }, [])
  const details = registered?.owner === owner ? registered : null
  const detailsVisible = Boolean(details?.open && !ws.dockOpen)
  const visible = ws.dockOpen || detailsVisible
  const lastSidebar = useRef<{ owner: string | null; tool: boolean } | undefined>(undefined)
  const selectDetails = () => {
    lastSidebar.current = { owner, tool: false }
    ws.workspaceActions.setDockOpen(false)
    details?.openDetails()
  }
  const toggle = () => {
    if (ws.dockOpen) {
      lastSidebar.current = { owner, tool: true }
      ws.workspaceActions.setDockOpen(false)
    } else if (details?.open) {
      lastSidebar.current = { owner, tool: false }
      details.closeDetails()
    } else if (lastSidebar.current?.owner === owner && lastSidebar.current.tool) {
      ws.workspaceActions.setDockOpen(true)
    } else details?.openDetails()
  }
  // A link or native tool request can open the dock outside these tabs. Keep one
  // surface visible, while a newly requested summary can still take its place.
  const [previous, setPrevious] = useState({ owner, open: Boolean(details?.open) })
  useLayoutEffect(() => {
    const opened = previous.owner === owner && !previous.open && details?.open
    if (details?.open && ws.dockOpen) {
      if (opened) ws.workspaceActions.setDockOpen(false)
      else details.closeDetails()
    }
    if (previous.owner !== owner || previous.open !== Boolean(details?.open))
      setPrevious({ owner, open: Boolean(details?.open) })
  }, [details, owner, previous, ws.dockOpen, ws.workspaceActions])

  return (
    <ConversationSidebarContext.Provider
      value={{ owner, target, visible, detailsVisible, register, toggle, selectDetails }}
    >
      <div className="workspace-conversation-surface relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <div className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
          <div
            className={clsx('min-h-0 min-w-0 flex-1', ws.mainPageTab ? 'hidden' : 'flex')}
            inert={taskOpen}
          >
            <WorkspaceSessionPane
              ws={ws}
              user={user}
              workspaceExpanded={(ws.dockOpen && ws.workspaceDockExpanded) || ws.mainPageOpen}
              onOpenTask={setTaskSessionId}
            />
          </div>
          {ws.mainPageTab && (
            <WorkspaceMainPage key={ws.mainPageTab.id} ws={ws} user={user} tab={ws.mainPageTab} />
          )}
          {taskOpen && taskSessionId && ws.scope?.teamId && (
            <BotTaskMode
              ws={ws}
              user={user}
              teamId={ws.scope.teamId}
              sessionId={taskSessionId}
              onSessionChange={setTaskSessionId}
              onBack={() => setTaskSessionId(null)}
            />
          )}
        </div>
        <WorkspaceDockPanels ws={ws} user={user} details={details} summaryTarget={setTarget} />
      </div>
    </ConversationSidebarContext.Provider>
  )
}
