import { clsx } from 'clsx'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { AgentPanel } from '../../components/agent/AgentPanel'
import { EditableConversationTitle } from '../../components/agent/panel/ConversationTitleEditor'
import { SessionHeaderMenu } from '../../components/agent/SessionHeaderMenu'
import { SessionParticipants } from '../../components/agent/SessionParticipants'
import { SessionTitlebarResources } from '../../components/agent/SessionTitlebarResources'
import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { ChatSummaryPanel } from '../../components/agent/summary/ChatSummaryPanel'
import { ChatSummaryToggle } from '../../components/agent/summary/ChatSummaryToggle'
import { LinkedTasks } from '../../components/channels/LinkedWork'
import { ProjectMark } from '../../components/sidebar/ProjectMark'
import { HeaderEdge } from '../../components/ui/header-edge'
import { t } from '../../i18n'

import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from './CornerSidebarToggle'
import { PaneCloseButton } from './PaneCloseButton'
import { PaneGrip } from './PaneGrip'
import { PaneMenu } from './PaneMenu'
import { SessionFindBar } from './SessionFindBar'
import { useAgentPane } from './useAgentPane.ts'

export function WorkspaceAgentPane(props: Parameters<typeof useAgentPane>[0]) {
  const paneState = useAgentPane(props)
  const {
    ws,
    teamId,
    user,
    workspaceExpanded,
    foreground,
    codeHost,
    pane,
    paneId,
    sidebar,
    paneInFront,
    dockOpen,
    agentSidebarPendingFork,
    agentSidebarPendingImport,
    auditChatLocate,
    clearAgentSidebarPendingFork,
    consumeChatPrompt,
    enqueueChatPrompt,
    currentTeam,
    unbound,
    pendingChatPrompt,
    selectedSessionId,
    selectedSessionReadOnly,
    setAgentSidebarPendingFork,
    stableOpenNgertiinLinkFromChat,
    stableOpenSessionResource,
    currentHeading,
    handleTitleChange,
    summaryOpen,
    savedSessionId,
    renamingSessionId,
    setRenamingSessionId,
    linked,
    inputQueue,
    openQuestions,
    runtimeUrlRef,
    runtimeKubeContextRef,
    handleSessionChange,
    openDockTab,
    handleOpenAgentSettings,
    handleImportConsumed,
    handleLocateConsumed,
    handleOpenRequest,
    transcriptRef,
    titlebarRef,
    compact,
    tight,
    mayRename,
  } = paneState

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
            {codeHost?.project ? (
              <span
                className="hidden max-w-[40%] shrink-0 items-center gap-2 text-tertiary @[460px]:inline-flex"
                title={codeHost.project.rootPath}
              >
                <ProjectMark project={codeHost.project} />
                <span className="truncate">{codeHost.project.name}</span>
                <span className="font-normal opacity-60">/</span>
              </span>
            ) : (
              selectedSessionId && (
                <AgentAvatar
                  agentId={selectedSessionId}
                  provider={currentHeading.runtime}
                  face={false}
                  animated
                />
              )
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
              canFork={Boolean(codeHost) && !selectedSessionReadOnly}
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
              newChatDraftId={codeHost?.draft ? `code:${codeHost.draft.id}` : paneId}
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
                  text: ` ${JSON.stringify(path)} `,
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
