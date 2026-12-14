import { useStableCallback } from '../../hooks/useStableCallback'
import { useCodeHost } from './code/CodeContext'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useLinkedWork } from '../../components/channels/useLinkedWork'
import { useOpenQuestions } from '../../components/agent/summary/useOpenQuestions'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { useConversationSidebar } from './ConversationSidebarContext'
import { useTitlebarFit } from './titlebarFit'
import { usePaneSummary } from './usePaneSummary'
import { useSessionHeading } from './useSessionHeading'
import { usePaneId, useWorkspacePane } from './WorkspacePaneContext'
import type { WorkspaceController } from './useWorkspaceController'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { UserInfo } from '../../types'

export function useAgentPane({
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

  return {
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
  }
}
