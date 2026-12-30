import { clsx } from 'clsx'
import {
  Activity,
  memo,
  useEffect,
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { useRegisterPaneSession } from '../../lib/chatSummaryPanel'

import { BotTaskMode } from './BotTaskMode'
import { readTask, taskMode, useWorkTarget, setWorkMode, workMode } from './code/workMode'
import {
  ConversationSidebarContext,
  ConversationSidebarMetaContext,
} from './ConversationSidebarContext'
import { ModeSlide } from './ModeSlide'
import { OpeningBotChat } from './OpeningBotChat'
import { category, openSidebarTool } from './sidebarTool'
import { WorkspaceDockPanels } from './WorkspaceDockPanels'
import { WorkspaceMainPage } from './WorkspaceMainPage'
import { usePaneId } from './WorkspacePaneContext'
import { WorkspaceSessionPane } from './WorkspaceSessionPane'

import type { SidebarDetails } from './ConversationSidebarContext'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'
import type { ReactNode } from 'react'

const CodeWorkspace = lazy(() =>
  import('./code/CodeWorkspace').then((module) => ({ default: module.CodeWorkspace })),
)

/**
 * The conversation or management page, with room for a Task or the workspace dock.
 */
export function WorkspaceConversationSurface({
  ws,
  user,
}: {
  ws: WorkspaceController
  user: UserInfo
}) {
  const teamId = ws.scope?.teamId ?? ''
  const paneId = usePaneId()
  const target = useWorkTarget(teamId, paneId, ws.selectedSessionId, ws.mainPageOpen)
  const destination = ws.surfaceHistory[ws.surfaceHistoryIndex]?.draftSurface

  useLayoutEffect(() => {
    if (!teamId || ws.mainPageOpen || ws.selectedSessionId || !destination) return
    const saved = workMode(teamId, paneId)

    if (destination === 'flow') setWorkMode(teamId, paneId, { mode: 'flow', flow: null })
    else if (destination.startsWith('code:')) {
      const draftId = destination.slice('code:'.length)

      if (saved.drafts.some((draft) => draft.id === draftId))
        setWorkMode(teamId, paneId, { mode: 'code', code: null, draftId })
    }
  }, [destination, teamId, paneId, ws.selectedSessionId, ws.mainPageOpen])
  useRegisterPaneSession(paneId, ws.selectedSessionId)
  if (!teamId) return null
  if (ws.openingBotChat)
    return <OpeningBotChat teamId={teamId} paneId={paneId} store={ws.workspaceStore} />

  const code = target.mode === 'code'
  const flow = target.mode === 'flow'
  const page = ws.mainPageTab?.active
  const board = flow && page === 'team.board' && !ws.dockOpen
  const draft =
    code &&
    !ws.selectedSessionId &&
    !target.state.drafts.find((row) => row.id === target.state.draftId)?.projectId

  return (
    <ModeSlide
      key={JSON.stringify([user.id, teamId, paneId])}
      mode={target.mode}
      page={ws.settingsOpen ? 'settings' : page}
    >
      {!target.mode && (
        <div className="m-auto text-sm text-secondary">
          {target.error ? t('This task is unavailable') : t('Loading…')}
        </div>
      )}
      <ModeCache active={code} retain={draft}>
        <Suspense fallback={<div className="m-auto text-sm text-secondary">{t('Loading…')}</div>}>
          <CodeWorkspace ws={ws} user={user} teamId={teamId} task={target.task} />
        </Suspense>
      </ModeCache>
      <ModeCache active={flow} retain={board}>
        <FlowWorkspace ws={ws} user={user} teamId={teamId} />
      </ModeCache>
    </ModeSlide>
  )
}

// Keep at most one inactive tree per pane. Activity disconnects effects, and the
// memo boundary keeps the destination's controller out of the inactive tree.
const ModeContent = memo(
  ({ children }: { active: boolean; children: ReactNode }) => children,
  (_, next) => !next.active,
)

function ModeCache({
  active,
  retain,
  children,
}: {
  active: boolean
  retain: boolean
  children: ReactNode
}) {
  const [warm, setWarm] = useState(active && retain)

  // Only the active view knows whether its draft or board should stay mounted.
  if (active && warm !== retain) setWarm(retain)

  useEffect(() => {
    if (active || !warm) return
    const expiry = setTimeout(() => setWarm(false), 30_000)

    return () => clearTimeout(expiry)
  }, [active, warm])

  if (!active && !warm) return null

  return (
    <Activity mode={active ? 'visible' : 'hidden'}>
      <ModeContent active={active}>{children}</ModeContent>
    </Activity>
  )
}

function FlowWorkspace({
  ws,
  user,
  teamId,
}: {
  ws: WorkspaceController
  user: UserInfo
  teamId: string
}) {
  const sessions = useAgentSessions(teamId, false)
  const navigation = useRef(0)
  const [task, setTask] = useState<{ id: string; side: boolean } | null>(null)

  useLayoutEffect(
    () => () => {
      navigation.current++
    },
    [ws.selectedSessionId, ws.mainPageOpen, teamId, task?.id],
  )
  const surfaceKey = `${ws.scope?.teamId ?? ''}:${ws.selectedSessionId ?? ''}:${ws.mainPageOpen}`
  const [seededSurfaceKey, setSeededSurfaceKey] = useState(surfaceKey)

  if (seededSurfaceKey !== surfaceKey) {
    setSeededSurfaceKey(surfaceKey)
    setTask(null)
  }
  const fullTask = task?.side === false
  const owner = ws.mainPageOpen ? null : fullTask ? task.id : ws.selectedSessionId
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const [registered, setRegistered] = useState<SidebarDetails | null>(null)
  const register = useCallback((details: SidebarDetails) => {
    setRegistered(details)

    return () => setRegistered((current) => (current === details ? null : current))
  }, [])
  const details = owner && registered?.owner === owner ? registered : null
  const visible = ws.dockOpen || Boolean(details?.open)
  const lastSidebar = useRef<{ owner: string | null; tool: boolean } | undefined>(undefined)
  const selectDetails = useStableCallback(() => {
    lastSidebar.current = { owner, tool: false }
    ws.workspaceActions.setDockOpen(false)
    details?.openDetails()
  })
  const toggle = useStableCallback(() => {
    if (ws.dockOpen) {
      lastSidebar.current = { owner, tool: true }
      ws.workspaceActions.setDockOpen(false)
    } else if (details?.open) {
      lastSidebar.current = { owner, tool: false }
      details.closeDetails()
    } else if (lastSidebar.current?.owner === owner && lastSidebar.current.tool) {
      ws.workspaceActions.setDockOpen(true)
    } else details?.openDetails()
  })
  const openBotComputer = useStableCallback(() => {
    if (details?.kind === 'Agent') openSidebarTool(ws, details, 'Computer', details.sessionId)
  })
  const tool = ws.dockOpen ? category(ws.activeTab?.active) : undefined
  const sidebarValue = useMemo(
    () => ({
      owner,
      target,
      visible,
      register,
      toggle,
      selectDetails,
      tool,
      openBotComputer,
    }),
    [owner, target, visible, register, toggle, selectDetails, tool, openBotComputer],
  )
  const sidebarMeta = useMemo(() => ({ owner }), [owner])
  // A link or native tool request can open the dock outside these tabs. Keep one
  // surface visible, while a newly requested summary can still take its place.
  const previous = useRef({ owner, open: Boolean(details?.open) })

  useLayoutEffect(() => {
    const opened = previous.current.owner === owner && !previous.current.open && details?.open

    previous.current = { owner, open: Boolean(details?.open) }

    if (task?.side && (opened || ws.dockOpen)) setTask(null)
    if (details?.open && ws.dockOpen) {
      if (opened) ws.workspaceActions.setDockOpen(false)
      else details.closeDetails()
    }
  }, [details, owner, ws.dockOpen, ws.workspaceActions, task?.side])

  const openTask = async (id: string, placement?: 'side') => {
    try {
      const attempt = ++navigation.current

      if (placement === 'side') {
        if (ws.dockOpen) ws.workspaceActions.setDockOpen(false)
        if (details?.open) details.closeDetails()
        setTask({ id, side: true })

        return
      }
      const session =
        sessions.data?.find((row) => row.sessionId === id) ?? (await readTask(teamId, id))

      if (attempt !== navigation.current) return
      if (taskMode(session) === 'code') ws.workspaceActions.selectSession(id, { teamId })
      else setTask({ id, side: false })
    } catch (error) {
      toast.apiError(t('This task is unavailable'), error)
    }
  }

  return (
    <ConversationSidebarMetaContext.Provider value={sidebarMeta}>
      <ConversationSidebarContext.Provider value={sidebarValue}>
        <div
          data-flow-docked={Boolean(details)}
          className="workspace-conversation-surface relative flex flex-1 min-h-0 min-w-0 overflow-hidden"
        >
          <div className="@container/flow relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
            <div
              className={clsx(
                'min-h-0 min-w-0 flex-1',
                ws.mainPageTab ? 'hidden' : 'flex',
                task?.side && 't-task-underlay',
              )}
              inert={fullTask}
            >
              <WorkspaceSessionPane
                ws={ws}
                user={user}
                workspaceExpanded={(ws.dockOpen && ws.workspaceDockExpanded) || ws.mainPageOpen}
                onOpenTask={(id, placement) => void openTask(id, placement)}
              />
            </div>
            {ws.mainPageTab && (
              <WorkspaceMainPage key={ws.mainPageTab.id} ws={ws} user={user} tab={ws.mainPageTab} />
            )}
            {task && !ws.mainPageOpen && (
              <BotTaskMode
                ws={ws}
                user={user}
                teamId={teamId}
                sessionId={task.id}
                onMaximize={task.side ? () => void openTask(task.id) : undefined}
                onSessionChange={(id) => void openTask(id, task.side ? 'side' : undefined)}
                onBack={() => setTask(null)}
              />
            )}
          </div>
          <WorkspaceDockPanels ws={ws} user={user} details={details} summaryTarget={setTarget} />
        </div>
      </ConversationSidebarContext.Provider>
    </ConversationSidebarMetaContext.Provider>
  )
}
