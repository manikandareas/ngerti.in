import { useStableCallback } from '../../hooks/useStableCallback'
import { useCodeHost } from './code/CodeContext'
import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { clsx } from 'clsx'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { LinkedTasks } from '../../components/channels/LinkedWork'
import { useLinkedWork } from '../../components/channels/useLinkedWork'
import { AgentPanel } from '../../components/agent/AgentPanel'
import { EditableConversationTitle } from '../../components/agent/panel/ConversationTitleEditor'
import { SessionHeaderMenu } from '../../components/agent/SessionHeaderMenu'
import { SessionParticipants } from '../../components/agent/SessionParticipants'
import { SessionTitlebarResources } from '../../components/agent/SessionTitlebarResources'
import { ChatSummaryPanel } from '../../components/agent/summary/ChatSummaryPanel'
import { ChatSummaryToggle } from '../../components/agent/summary/ChatSummaryToggle'
import { useOpenQuestions } from '../../components/agent/summary/useOpenQuestions'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { HeaderEdge } from '../../components/ui/header-edge'
import { t } from '../../i18n'

import { useConversationSidebar } from './ConversationSidebarContext'
import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from './CornerSidebarToggle'
import { PaneCloseButton } from './PaneCloseButton'
import { PaneGrip } from './PaneGrip'
import { PaneMenu } from './PaneMenu'
import { SessionFindBar } from './SessionFindBar'
import { useTitlebarFit } from './titlebarFit'
import { usePaneSummary } from './usePaneSummary'
import { useSessionHeading } from './useSessionHeading'
import { usePaneId, useWorkspacePane } from './WorkspacePaneContext'

import type { WorkspaceController } from './useWorkspaceController'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { UserInfo } from '../../types'

export function WorkspaceAgentPane({
  ws,
  teamId,
  user,
  workspaceExpanded = false,
  foreground = true,
}: {
  ws: WorkspaceController
  teamId: string
  user: UserInfo
  workspaceExpanded?: boolean
  foreground?: boolean
}) {
  const codeHost = useCodeHost()
  const pane = useWorkspacePane()
  const paneId = usePaneId()
  const sidebar = useConversationSidebar()
  const paneActive = pane?.active ?? true
  const paneInFront = foreground && paneActive && !ws.mainPageOpen
  const {
    activeKubeContext,
    activePageUrl,
    dockOpen,
    agentSidebarPendingFork,
    agentSidebarPendingImport,
    auditChatLocate,
    clearAgentSidebarPendingFork,
    consumeChatPrompt,
    enqueueChatPrompt,
    currentTeam,
    firstRunDevForced: unbound,
    openSettingsSection,
    pendingChatPrompt,
    setAgentSidebarPendingImport,
    setAuditChatLocate,
    selectedSessionId,
    selectedSessionReadOnly,
    setAgentSidebarPendingFork,
    workspaceActions,
    stableOpenNgertiinLinkFromChat,
    stableOpenSessionResource,
  } = ws
  const { currentHeading, handleTitleChange } = useSessionHeading(selectedSessionId)
  const { open: summaryOpen } = usePaneSummary()

  const savedSessionId = currentHeading.saved ? selectedSessionId : null
  // The titlebar menu's Rename opens the same inline editor as clicking the title.
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const linked = useLinkedWork(teamId, savedSessionId, paneInFront, (sessionId) =>
    workspaceActions.selectSession(sessionId, { teamId }),
  )
  const inputQueue = useSessionInputRequests(savedSessionId, teamId, undefined, linked.answerable)
  const openQuestions = useOpenQuestions(savedSessionId, inputQueue)
  // Read current context at dispatch without re-rendering the transcript when a tab changes.
  const runtimeUrlRef = useRef<string | undefined>(activePageUrl)
  const runtimeKubeContextRef = useRef<string | null | undefined>(activeKubeContext)

  useLayoutEffect(() => {
    runtimeUrlRef.current = activePageUrl
    runtimeKubeContextRef.current = activeKubeContext
  }, [activeKubeContext, activePageUrl])
  const handleSessionChange = useCallback(
    (sessionId: string | null, unshown?: string) => {
      if (!foreground) return
      if (!unshown) return workspaceActions.selectSession(sessionId, { keepMainPage: true })
      workspaceActions.forgetSession(unshown)
    },
    [workspaceActions, foreground],
  )
  const openDockTab = useCallback(
    (tabId: string) => {
      workspaceActions.activateTab(tabId)
      workspaceActions.setDockOpen(true)
    },
    [workspaceActions],
  )
  const handleOpenAgentSettings = useStableCallback(() => openSettingsSection('workspace.agent'))
  const handleImportConsumed = useStableCallback(() => setAgentSidebarPendingImport(null))
  const handleLocateConsumed = useStableCallback(() => setAuditChatLocate(null))
  const handleOpenRequest = useCallback(
    (sessionId: string, target?: JournalChatTarget) => {
      workspaceActions.selectSession(sessionId, { keepMainPage: true })
      setAuditChatLocate(target ? { sessionId, target } : null)
    },
    [setAuditChatLocate, workspaceActions],
  )
  const transcriptRef = useRef<HTMLDivElement>(null)
  const [titlebarRef, { compact, tight }] = useTitlebarFit()

  const mayRename = currentHeading.canRename === true

  return (
    <main
      data-workspace-focus-surface="session"
      // An expanded dock keeps the conversation mounted, but takes its space.
      inert={workspaceExpanded || !foreground}
      className={clsx(
        'relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden workspace-content-surface',
        (sidebar?.visible ?? dockOpen) && 'workspace-content-surface--leading',
        workspaceExpanded && 'workspace-content-surface--collapsed',
        ws.mainPageOpen || !foreground ? 'hidden' : 'flex',
      )}
    >
      <div className="workspace-session-body chat-titlebar-overlay-host relative flex min-h-0 w-full flex-1 flex-col">
        <div
          ref={titlebarRef}
          className={clsx(
            'workspace-agent-titlebar sheet-titlebar-row chat-titlebar-overlay flex items-center pl-3 pr-3',
            pane?.cornerPane && CORNER_TITLEBAR_CLASS,
          )}
        >
          <CornerSidebarToggle />
          {/* Drag area sits beside Share (no no-drag hole); it clips so chips never cover Share. */}
          <div
            key={`heading-${selectedSessionId ?? 'home'}`}
            className="titlebar-drag flex min-w-0 flex-1 self-stretch items-center gap-2 overflow-hidden text-[13px] font-medium text-secondary"
          >
            {selectedSessionId && (
              // A Task is its runtime here, even a Bot's: the face belongs to its chat.
              <AgentAvatar
                agentId={selectedSessionId}
                provider={currentHeading.runtime}
                face={false}
                animated
              />
            )}
            <EditableConversationTitle
              key={`title-${selectedSessionId ?? 'home'}`}
              sessionId={selectedSessionId}
              teamId={teamId}
              title={selectedSessionId ? currentHeading.title : t('New Task')}
              canRename={mayRename}
              editing={renamingSessionId === selectedSessionId}
              onEditingChange={(editing) =>
                setRenamingSessionId((current) =>
                  editing ? selectedSessionId : current === selectedSessionId ? null : current,
                )
              }
            />
            {savedSessionId &&
              !codeHost &&
              foreground &&
              !workspaceExpanded &&
              !ws.mainPageOpen && (
                <SessionTitlebarResources
                  key={`resources-${savedSessionId}`}
                  sessionId={savedSessionId}
                  teamId={teamId}
                  onOpen={stableOpenSessionResource}
                  onOpenTab={openDockTab}
                />
              )}
          </div>
          {savedSessionId && (
            <SessionParticipants
              key={savedSessionId}
              sessionId={savedSessionId}
              teamId={teamId}
              title={currentHeading.title}
              currentUserId={user.id}
              canManage={mayRename}
              compact={compact}
            />
          )}
          {savedSessionId && (
            <SessionHeaderMenu
              key={`menu-${savedSessionId}`}
              sessionId={savedSessionId}
              teamId={teamId}
              title={currentHeading.title}
              canRename={mayRename}
              canArchive={!selectedSessionReadOnly && currentHeading.canArchive === true}
              watching={currentHeading.watching}
              shortcutsActive={paneInFront && ws.chatShortcutsLive && !workspaceExpanded}
              onRename={() => setRenamingSessionId(savedSessionId)}
              onFork={() => setAgentSidebarPendingFork(savedSessionId)}
              canFork={!selectedSessionReadOnly}
              onClosePane={pane?.split ? pane.closePane : undefined}
              summaryInMenu={tight && !sidebar}
            />
          )}
          {!savedSessionId && pane?.split && <PaneMenu onClosePane={pane.closePane} />}
          {savedSessionId && !codeHost && (
            <ChatSummaryToggle
              active={paneInFront}
              hidden={tight}
              pendingCount={inputQueue.requests.length}
              sessionId={savedSessionId}
            />
          )}
          {codeHost?.toolbar}
          {pane?.split && <PaneCloseButton onClosePane={pane.closePane} />}
          {/* The rest of the header moves the window, so a pane moves by its grip. Electron cuts
            no-drag holes in page order, so the grip comes after the drag area it sits over. */}
          <PaneGrip label={currentHeading.title} />
        </div>
        <LinkedTasks rows={linked.rows} more={linked.more} />
        <SessionFindBar
          key={selectedSessionId ?? 'home'}
          rootRef={transcriptRef}
          active={paneInFront && !workspaceExpanded}
        />
        <HeaderEdge className="header-edge--overlay @container relative flex min-h-0 min-w-0 flex-1">
          <div ref={transcriptRef} className="flex min-h-0 min-w-0 flex-1">
            <AgentPanel
              key={`agent-main-${teamId}`}
              variant="page"
              open={!workspaceExpanded && foreground}
              userName={user.name}
              runtimeUrlRef={runtimeUrlRef}
              teamId={teamId}
              isTeamAdmin={currentTeam?.role === 'ADMINISTRATOR'}
              runtimeKubeContextRef={runtimeKubeContextRef}
              unbound={unbound}
              autoFocusComposer={!selectedSessionId && paneInFront && !dockOpen}
              // A pane in the background that opens a chat must not take the keyboard.
              focusComposerOnOpen={paneInFront}
              newChatRequest={ws.newChatRequest}
              newChatDraftId={codeHost?.draft ? 'code:' + codeHost.draft.id : paneId}
              sessionId={selectedSessionId}
              sessionReadOnly={selectedSessionReadOnly}
              openQuestions={openQuestions}
              onSessionChange={handleSessionChange}
              onOpenNgertiinLink={stableOpenNgertiinLinkFromChat}
              onOpenAgentSettings={handleOpenAgentSettings}
              pendingImport={foreground ? agentSidebarPendingImport : null}
              onImportConsumed={handleImportConsumed}
              pendingForkSessionId={foreground ? agentSidebarPendingFork : null}
              onForkConsumed={clearAgentSidebarPendingFork}
              pendingLocate={foreground ? auditChatLocate : null}
              onLocateConsumed={handleLocateConsumed}
              pendingPrompt={foreground ? pendingChatPrompt : null}
              onPromptConsumed={consumeChatPrompt}
              onTitleChange={handleTitleChange}
            />
          </div>
          {savedSessionId && !codeHost && (
            <ChatSummaryPanel
              sidebarOwner={savedSessionId}
              key={savedSessionId}
              open={summaryOpen}
              sessionId={savedSessionId}
              teamId={teamId}
              onOpenLink={stableOpenSessionResource}
              onOpenSession={handleSessionChange}
              onOpenSideSession={(id) => {
                if (!stableOpenNgertiinLinkFromChat(agentSessionUrl(teamId, id), true))
                  handleSessionChange(id)
              }}
              onReferenceWorkspaceFile={(path) =>
                enqueueChatPrompt({
                  text: ' ' + JSON.stringify(path) + ' ',
                  nonce: Date.now(),
                  mode: 'text',
                })
              }
              onOpenRequest={handleOpenRequest}
              requests={inputQueue.requests}
              requestsLoaded={inputQueue.loaded}
              requestsFailed={inputQueue.failed}
            />
          )}
        </HeaderEdge>
      </div>
    </main>
  )
}
