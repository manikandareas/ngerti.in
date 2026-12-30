import { clsx } from 'clsx'
import { useEffect, useRef } from 'react'

import { OutputsSection } from '../../components/agent/summary/SummarySections'
import { useChatSummary } from '../../components/agent/summary/useChatSummary'
import { t } from '../../i18n'

import { useConversationSidebar } from './ConversationSidebarContext'
import { ConversationSidebarTabs } from './ConversationSidebarTabs'
import { cycleFocusRegion, moveFocusWithDock } from './dockFocus'
import { WorkspaceMainPane } from './LazyPanes'
import { usePageWindow } from './pageWindow'
import { usePanelExit } from './usePanelExit'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { SidebarDetails } from './ConversationSidebarContext'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'
import type { CSSProperties } from 'react'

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
  const { scope, workspaceDockExpanded, dockOpen } = ws
  const { visible, display, dockRef, showTool, unified } = useDock(ws, details)
  const dockWidth = panelWidth(workspaceDockExpanded && dockOpen, showTool, details)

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
            className={clsx(
              'flex min-h-0 flex-col overflow-hidden',
              !showTool ? 'flex-1' : details.kind === 'Agent' ? 'max-h-[50%] shrink-0' : 'hidden',
            )}
          />
          <div
            className={clsx('flex min-h-0 flex-1 flex-col overflow-hidden', !showTool && 'hidden')}
          >
            {showTool && showsBotOutputs(ws, details) && (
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

function showsBotOutputs(ws: WorkspaceController, details: SidebarDetails) {
  const tab = ws.activeTab

  return (
    details.kind === 'Agent' &&
    tab?.active === 'team.files' &&
    tab.fileSource?.sessionId === details.sessionId &&
    !tab.fileSource.messageId
  )
}

function panelWidth(expanded: boolean, showTool: boolean, details?: SidebarDetails | null) {
  if (expanded) return '100%'
  const wide = showTool && details?.kind !== 'Agent'

  return wide ? 'min(100cqw, max(320px, 32cqw))' : 'min(100cqw, 360px)'
}

function useDock(ws: WorkspaceController, details?: SidebarDetails | null) {
  const sidebar = useConversationSidebar()
  const unified = Boolean(details && sidebar)
  const visible = unified && (ws.dockOpen || Boolean(details?.open))
  const {
    dockOpen,
    workspaceActions,
    setWorkspaceDockExpanded,
    scope,
    stableOpenNgertiinLinkFromChat,
  } = ws
  const dockRef = useRef<HTMLElement | null>(null)
  const mode = dockOpen ? 'tool' : 'details'
  const display = usePanelExit(dockRef, visible ? mode : null)
  const showTool = display === 'tool'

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

  return { visible, display, dockRef, showTool, unified }
}
