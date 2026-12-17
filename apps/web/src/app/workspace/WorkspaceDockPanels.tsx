import { clsx } from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { OutputsSection } from '../../components/agent/summary/SummarySections'
import { useChatSummary } from '../../components/agent/summary/useChatSummary'
import { t } from '../../i18n'

import { useConversationSidebar } from './ConversationSidebarContext'
import { ConversationSidebarTabs } from './ConversationSidebarTabs'
import { cycleFocusRegion, moveFocusWithDock } from './dockFocus'
import { usePanelExit } from './usePanelExit'
import { usePageWindow } from './pageWindow'
import { WorkspaceMainPane } from './WorkspaceMainPane'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { SidebarDetails } from './ConversationSidebarContext'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'
import type { CSSProperties, PointerEvent } from 'react'

/** The unified secondary sidebar beside a conversation (details + workspace tools). */
export function WorkspaceDockPanels({
  ws,
  user,
  details,
  summaryTarget,
}: {
  ws: WorkspaceController
  user: UserInfo
  details?: SidebarDetails | null
  summaryTarget?: (node: HTMLDivElement | null) => void
}) {
  const sidebar = useConversationSidebar()
  const unified = Boolean(details && sidebar)
  const visible = unified && (ws.dockOpen || Boolean(details?.open))
  const {
    dockOpen,
    workspaceActions,
    workspaceDockExpanded,
    setWorkspaceDockExpanded,
    scope,
    stableOpenNgertiinLinkFromChat,
  } = ws
  const dockRef = useRef<HTMLElement | null>(null)
  const display = usePanelExit(dockRef, visible ? (dockOpen ? 'tool' : 'details') : null)
  const showTool = display === 'tool'
  const [widthVw, setWidthVw] = useState(() => {
    const stored = Number(localStorage.getItem('ngertiin.workspaceDockWidthVw'))

    return Number.isFinite(stored) && stored > 0 ? Math.min(40, Math.max(24, stored)) : 32
  })
  const [dragging, setDragging] = useState(false)
  const resize = useRef<{
    pointer: number
    right: number
    width: number
    next: number
    frame: number
  } | null>(null)

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || resize.current) return
    const bounds = dockRef.current?.parentElement?.getBoundingClientRect()

    if (!bounds?.width) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    resize.current = {
      pointer: event.pointerId,
      right: bounds.right,
      width: bounds.width,
      next: widthVw,
      frame: 0,
    }
    setDragging(true)
  }
  const moveResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = resize.current

    if (drag?.pointer !== event.pointerId) return
    drag.next = Math.min(40, Math.max(24, ((drag.right - event.clientX) / drag.width) * 100))
    if (drag.frame) return
    drag.frame = requestAnimationFrame(() => {
      drag.frame = 0
      setWidthVw(drag.next)
    })
  }
  const finishResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = resize.current

    if (drag?.pointer !== event.pointerId) return
    if (drag.frame) cancelAnimationFrame(drag.frame)
    resize.current = null
    setWidthVw(drag.next)
    setDragging(false)
  }

  const resizable = visible && !workspaceDockExpanded

  if (dragging && !resizable) setDragging(false)
  useEffect(() => {
    if (resizable) return
    if (resize.current?.frame) cancelAnimationFrame(resize.current.frame)
    resize.current = null
  }, [resizable])
  useEffect(
    () => () => {
      if (resize.current?.frame) cancelAnimationFrame(resize.current.frame)
    },
    [],
  )

  useEffect(() => {
    if (!dragging) localStorage.setItem('ngertiin.workspaceDockWidthVw', String(widthVw))
  }, [dragging, widthVw])

  usePageWindow(stableOpenNgertiinLinkFromChat, dockOpen, setWorkspaceDockExpanded)

  useEffect(() => {
    if (!dockOpen) setWorkspaceDockExpanded(false)
  }, [dockOpen, setWorkspaceDockExpanded])

  // ⌘J opens or closes the conversation sidebar, taking the caret along. ⇧⌘↩
  // expands or restores the workspace tool panel when open.
  const paneActive = useWorkspacePane()?.active ?? true
  const dockKeysLive = paneActive && Boolean(scope?.teamId)

  useEffect(() => {
    if (!dockKeysLive || typeof window.api.onAppShortcut !== 'function') return

    return window.api.onAppShortcut((action) => {
      if (action === 'focus-next-region' || action === 'focus-previous-region') {
        // Not behind Settings or a takeover, the gate the chat's own keys use.
        if (ws.chatShortcutsLive) {
          cycleFocusRegion(dockRef.current, visible, action === 'focus-next-region' ? 1 : -1)
        }

        return
      }
      if (!unified) return
      if (action === 'toggle-dock') {
        // Focus the still-visible chat before the closing sidebar becomes inert.
        if (visible) moveFocusWithDock(dockRef.current, false)
        sidebar?.toggle()
        window.requestAnimationFrame(() => moveFocusWithDock(dockRef.current, !visible))

        return
      }
      if (action !== 'toggle-dock-expanded') return
      if (dockOpen) {
        setWorkspaceDockExpanded((expanded) => !expanded)

        return
      }
      if (ws.activeTab && ws.activeTab.active !== 'team.new-tab') {
        workspaceActions.setDockOpen(true)
        setWorkspaceDockExpanded(true)
      }
    })
  }, [
    dockKeysLive,
    dockOpen,
    workspaceActions,
    setWorkspaceDockExpanded,
    ws.activeTab,
    ws.chatShortcutsLive,
    unified,
    sidebar,
    visible,
  ])

  const dockWidth =
    workspaceDockExpanded && dockOpen
      ? '100%'
      : `min(100cqw, max(320px, min(40cqw, ${String(widthVw)}cqw)))`

  if (!scope?.teamId) return null

  return (
    <aside
      data-workspace-focus-surface="tab"
      data-dock-open={visible}
      data-panel-visible={visible}
      ref={dockRef}
      inert={!visible}
      style={{ '--dock-width': dockWidth } as CSSProperties}
      className={clsx(
        'workspace-sliding-panel workspace-docked-panel relative z-10 min-h-0 shrink-0 flex-col overflow-hidden',
        display && unified ? 'flex' : 'hidden',
      )}
    >
      {visible && !workspaceDockExpanded && (
        <div
          role="separator"
          aria-label={t('Resize sidebar')}
          aria-orientation="vertical"
          aria-valuenow={Math.round(widthVw)}
          aria-valuemin={24}
          aria-valuemax={40}
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            setWidthVw((width) =>
              Math.min(40, Math.max(24, width + (event.key === 'ArrowLeft' ? 2 : -2))),
            )
          }}
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={finishResize}
          onPointerCancel={finishResize}
          onLostPointerCapture={finishResize}
          className="group absolute bottom-0 left-0 top-0 z-20 w-2 cursor-col-resize touch-none select-none"
        >
          <div
            className={clsx(
              'h-full w-1 transition-colors',
              dragging ? 'bg-action-primary/30' : 'group-hover:bg-state-hover',
            )}
          />
        </div>
      )}
      {unified && details && (
        <div
          className={clsx(
            details.kind === 'Agent' && 'bot-dock',
            'workspace-content-surface flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            !workspaceDockExpanded && 'workspace-content-surface--trailing',
          )}
        >
          <ConversationSidebarTabs
            key={details.owner}
            ws={ws}
            details={details}
            showTool={showTool}
          />
          <div
            ref={summaryTarget}
            className={clsx('flex min-h-0 flex-1 flex-col overflow-hidden', showTool && 'hidden')}
          />
          <div
            className={clsx('flex min-h-0 flex-1 flex-col overflow-hidden', !showTool && 'hidden')}
          >
            {showTool &&
              details.kind === 'Agent' &&
              ws.activeTab?.active === 'team.files' &&
              ws.activeTab.fileSource?.sessionId === details.sessionId &&
              !ws.activeTab.fileSource.messageId && (
                <BotOutputs
                  key={details.sessionId}
                  sessionId={details.sessionId}
                  teamId={scope.teamId}
                />
              )}
            <WorkspaceMainPane ws={ws} user={user} />
          </div>
        </div>
      )}
    </aside>
  )
}

function BotOutputs({ sessionId, teamId }: { sessionId: string; teamId: string }) {
  const { outputs } = useChatSummary(sessionId, teamId)

  if (!outputs.length) return null

  return (
    <details className="mx-4 max-h-[35%] shrink-0 overflow-y-auto border-b border-line-control py-2">
      <summary className="cursor-pointer text-[13px] font-medium text-main">
        {t('Shared in chat')} · {outputs.length}
      </summary>
      <OutputsSection teamId={teamId} sessionId={sessionId} files={outputs} />
    </details>
  )
}
