import { useCallback, useEffect, useRef } from 'react'

import { api } from '../../api'
import { writeAccountStorage } from '../../app/accountStorage'
import { LAST_TEAM_STORAGE_KEY } from '../../app/workspaceTabState'
import { useStableCallback } from '../../hooks/useStableCallback'
import { ATLAS_WEB_BASE_URL } from '../../lib/webBaseUrl'

import { exposeDockBrowserTabs } from './store/dockBrowserTabs'
import { selectScope } from './store/workspaceState'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { WorkspaceAccountsResult } from './useWorkspaceAccounts'
import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceInvitationsResult } from './useWorkspaceInvitations'
import type { WorkspaceNamespacesResult } from './useWorkspaceNamespaces'
import type { WorkspaceScopeActionsResult } from './useWorkspaceScopeActions'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceTeamResourcesResult } from './useWorkspaceTeamResources'
import type { WorkspaceTeamsResult } from './useWorkspaceTeams'
import type { WorkspaceProps } from './workspaceProps'
import type { AgentChatDeepLinkPayload, AgentFocusSessionPayload } from '../../api'
import type { JournalChatTarget } from '../../lib/journalEvent'

type Args = WorkspaceProps &
  WorkspaceShellStateResult &
  WorkspaceActiveTabResult &
  WorkspaceTabSyncResult &
  WorkspaceTeamsResult &
  WorkspaceInvitationsResult &
  WorkspaceTeamResourcesResult &
  WorkspaceNamespacesResult &
  WorkspaceAccountsResult &
  WorkspaceScopeActionsResult

export function useWorkspaceAgentLinks(a: Args) {
  const pane = useWorkspacePane()
  const paneActive = pane?.active ?? true
  const focusSession = pane?.focusSession
  const {
    user,
    workspaceActions,
    setError,
    setAgentSidebarPendingImport,
    setAgentSidebarPendingFork,
    setAuditChatLocate,
    openAgentChatWithPrompt,
    workspaceStore,
    openConversationInNewTab,
    openInChat,
  } = a

  const openAgentChatDeepLink = useCallback(
    (payload: AgentChatDeepLinkPayload) => {
      if (payload.teamId) workspaceActions.openTeamTab(payload.teamId)
      const text = [
        payload.prompt,
        payload.cwd ? `Working directory: ${payload.cwd}` : '',
        payload.source ? `Source: ${payload.source}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')

      openAgentChatWithPrompt(text, {
        teamId: payload.teamId,
        filePaths: payload.files,
        send: payload.autoSend,
      })
    },
    [openAgentChatWithPrompt, workspaceActions],
  )

  useEffect(() => {
    if (paneActive) return api.onAgentChatDeepLink(openAgentChatDeepLink)
  }, [paneActive, openAgentChatDeepLink])

  // Clicking the "agent finished" notification: the main process only raises
  // the window, so the surface still holding that conversation has to be
  // brought forward here.
  // The iPhone's Dock panel asks for one of its browser tabs the same way, naming the dock tab.
  const focusAgentSession = useCallback(
    ({ sessionId, teamId, dockTab }: AgentFocusSessionPayload) => {
      if (!focusSession?.(sessionId, teamId)) openConversationInNewTab(sessionId, teamId)
      if (!dockTab) return
      workspaceActions.activateTab(dockTab)
      workspaceActions.setDockOpen(true)
    },
    [focusSession, openConversationInNewTab, workspaceActions],
  )

  useEffect(
    () =>
      exposeDockBrowserTabs({
        userId: user.id,
        getState: workspaceStore.getState,
        actions: workspaceStore.actions,
      }),
    [user.id, workspaceStore],
  )

  useEffect(() => {
    if (paneActive) return api.onAgentFocusSession(focusAgentSession)
  }, [paneActive, focusAgentSession])

  // Resume the owner's conversation or offer a plan mention in a writable chat.
  const planChatInFlightRef = useRef(false)
  const openPlanInChat = useCallback(
    (planId: string) => {
      const tid = selectScope(workspaceStore.getState())?.teamId

      // A double click should open just one conversation.
      if (!planId || !tid || planChatInFlightRef.current) return
      planChatInFlightRef.current = true
      const seedPlanLink = () => openInChat(`${ATLAS_WEB_BASE_URL}/teams/${tid}/plans/${planId}`)

      // Keep a writable source. Shared plans can be referenced in the user's own conversation.
      void api
        .agentGetPlan(planId, tid)
        .then((plan) => {
          if (!plan.sourceConversationId) {
            seedPlanLink()

            return
          }
          if (plan.createdBy === user.id) {
            workspaceActions.selectSession(plan.sourceConversationId)
          } else {
            seedPlanLink()
          }
        })
        .catch(seedPlanLink)
        .finally(() => {
          planChatInFlightRef.current = false
        })
    },
    [openInChat, user.id, workspaceActions, workspaceStore],
  )

  // Open a conversation surfaced by the Audit log: always a
  // read-only viewer, own session or not — an audit surface must never expose
  // approve/composer/fork. The backend already serves foreign team sessions
  // read-only; the flag additionally forces read-only for one's own.
  const openAuditConversation = useCallback(
    (sessionId: string, locate?: JournalChatTarget) => {
      if (!sessionId) return
      // A pending fork/import queued just before this click would land a
      // writable tab over the audit view — the audit open supersedes both.
      setAgentSidebarPendingFork(null)
      setAgentSidebarPendingImport(null)
      workspaceActions.selectSession(sessionId, { readOnly: true })
      setAuditChatLocate(locate ? { sessionId, target: locate } : null)
    },
    [
      setAgentSidebarPendingFork,
      setAgentSidebarPendingImport,
      setAuditChatLocate,
      workspaceActions,
    ],
  )

  const closeOtherPanes = useStableCallback(() => pane?.closeOtherPanes())
  const switchTeam = useCallback(
    (nextTeamId: string) => {
      closeOtherPanes()
      workspaceActions.switchTeam(nextTeamId)
      writeAccountStorage(LAST_TEAM_STORAGE_KEY, nextTeamId)
      setError(null)
    },
    [closeOtherPanes, setError, workspaceActions],
  )

  return {
    openPlanInChat,
    openAuditConversation,
    switchTeam,
  }
}

export type WorkspaceAgentLinksResult = ReturnType<typeof useWorkspaceAgentLinks>
