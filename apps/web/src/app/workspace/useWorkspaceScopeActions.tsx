import { useCallback } from 'react'

import { isObservabilityActive } from '../../app/navItems'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { DEFAULT_KEY } from '../../lib/appRoutes'
import { copyLinkWithFeedback } from '../../lib/copyLink'
import { isTeamId } from '../../lib/teamId'

import { workMode } from './code/workMode'
import { messageBot, newWorkspaceConversation } from './messageBot'
import { usePaneId } from './WorkspacePaneContext'
import { selectActiveTab, selectScope } from './store/workspaceState'

import type { WorkspaceAccountsResult } from './useWorkspaceAccounts'
import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceInvitationsResult } from './useWorkspaceInvitations'
import type { WorkspaceNamespacesResult } from './useWorkspaceNamespaces'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceTeamResourcesResult } from './useWorkspaceTeamResources'
import type { WorkspaceTeamsResult } from './useWorkspaceTeams'
import type { WorkspaceProps } from './workspaceProps'
import type { AgentPromptSeed, WorkspaceTabState } from '../../app/workspaceTabState'
import type { AgentSessionSnapshot } from '../../components/agent/AgentPanel'
import type { Scope } from '../../types'

type Args = WorkspaceProps &
  WorkspaceShellStateResult &
  WorkspaceActiveTabResult &
  WorkspaceTabSyncResult &
  WorkspaceTeamsResult &
  WorkspaceInvitationsResult &
  WorkspaceTeamResourcesResult &
  WorkspaceNamespacesResult &
  WorkspaceAccountsResult

/**
 * A tab entering `next` on `defaultActive`, or on the scope's default page. A
 * team lands on the agent home: Connectors is a dialog, not a page to land on.
 */
export function enterScopeTabUpdate(
  tab: WorkspaceTabState,
  next: Scope,
  defaultActive?: string,
): WorkspaceTabState {
  const nextActive = defaultActive ?? (next.kind === 'team' ? 'team.agent' : DEFAULT_KEY[next.kind])
  const keepsObservability =
    nextActive === 'observability.dashboards' && isObservabilityActive(tab.active)

  return {
    ...tab,
    scope: next,
    active: nextActive,
    // Entering the agent page (e.g. the "Home" breadcrumb) always means
    // Agent Home, never a silently-reopened conversation — same rule as the
    // left "Agent" nav item.
    agentSessionId: nextActive === 'team.agent' ? null : tab.agentSessionId,
    target: null,
    grafanaInstance: keepsObservability ? tab.grafanaInstance : null,
    dashboardTarget: keepsObservability ? tab.dashboardTarget : null,
    traceDatasourceTarget: keepsObservability ? tab.traceDatasourceTarget : null,
    logDatasourceTarget: keepsObservability ? tab.logDatasourceTarget : null,
    // Scope changes land on a section root — drop any open connector
    // drill-down, and any open dashboard so Dashboards shows its list page.
    connectorDetail: null,
    ngertiinDashboard: null,
    filter: '',
    refreshKey: tab.refreshKey + 1,
    count: 0,
    viewLoading: false,
    sshTerminal: null,
  }
}

export function useWorkspaceScopeActions(a: Args) {
  const paneId = usePaneId()
  const {
    workspaceStore,
    workspaceActions,
    setAgentSidebarPendingImport,
    setWorkspaceDockExpanded,
    chatPromptNonceRef,
    setPendingChatPromptQueue,
    updateTab,
  } = a

  const enterScopeInTab = useCallback(
    (tabId: string, next: Scope, defaultActive?: string) => {
      updateTab(tabId, (tab) => enterScopeTabUpdate(tab, next, defaultActive))
    },
    [updateTab],
  )

  const enterScope = useCallback(
    (next: Scope, defaultActive?: string) => {
      const tab = selectActiveTab(workspaceStore.getState())

      if (tab) enterScopeInTab(tab.id, next, defaultActive)
    },
    [enterScopeInTab, workspaceStore],
  )

  const dockAgentToSidebar = useCallback(
    (snapshot: AgentSessionSnapshot | null) => {
      const tab = selectActiveTab(workspaceStore.getState())

      if (!tab) return
      setAgentSidebarPendingImport(snapshot)
      workspaceActions.selectSession(snapshot?.sessionId ?? null)
      updateTab(tab.id, (cur) =>
        cur.active === 'team.agent'
          ? {
              ...cur,
              active: 'team.new-tab',
              filter: '',
              count: 0,
              agentSessionId: null,
            }
          : cur,
      )
      workspaceActions.setDockOpen(true)
    },
    [setAgentSidebarPendingImport, updateTab, workspaceActions, workspaceStore],
  )

  const openConversationInNewTab = useCallback(
    (sessionId: string, ownerTeamId?: string) => {
      if (!sessionId) return
      const teamId = isTeamId(ownerTeamId)
        ? ownerTeamId
        : selectScope(workspaceStore.getState())?.teamId

      if (!teamId) return
      workspaceActions.selectSession(sessionId, { teamId })
    },
    [workspaceActions, workspaceStore],
  )

  const copyLink = useCallback(
    (href: string) =>
      copyLinkWithFeedback(href, (value) => navigator.clipboard.writeText(value), {
        onSuccess: () =>
          toast.success(t('Link copied'), undefined, {
            timeoutMs: 1200,
            dedupe: false,
          }),
        onError: () => toast.error(t('Could not copy link'), t('Clipboard was blocked.')),
      }).then(() => {}),
    [],
  )

  const enqueueChatPrompt = useCallback(
    (prompt: AgentPromptSeed) => {
      setPendingChatPromptQueue((prev) => [...prev, prompt])
    },
    [setPendingChatPromptQueue],
  )

  const consumeChatPrompt = useCallback(() => {
    setPendingChatPromptQueue((prev) => prev.filter((seed) => seed !== a.pendingChatPrompt))
  }, [setPendingChatPromptQueue, a.pendingChatPrompt])

  const consumeBotPrompt = useCallback(() => {
    setPendingChatPromptQueue((prev) => prev.filter((seed) => seed !== a.pendingBotPrompt))
  }, [setPendingChatPromptQueue, a.pendingBotPrompt])

  const openAgentChatWithPrompt = useCallback(
    (
      prompt: string,
      options?: {
        send?: boolean
        background?: boolean
        teamId?: string
        filePaths?: string[]
        mode?: 'mention' | 'text'
        current?: boolean
      },
    ) => {
      const teamId = options?.teamId ?? selectScope(workspaceStore.getState())?.teamId

      if (!teamId) return
      const seed = {
        text: prompt,
        filePaths: options?.filePaths,
        mode: options?.mode ?? 'text',
        nonce: ++chatPromptNonceRef.current,
      }

      if (!options?.background) {
        setWorkspaceDockExpanded(false)
        if (workMode(teamId, paneId).mode === 'flow') {
          enqueueChatPrompt({ ...seed, botTeamId: teamId, autoSend: false })
          messageBot(teamId, paneId, workspaceActions)

          return
        }
        if (!options?.current) newWorkspaceConversation(teamId, paneId, workspaceActions)
      }
      enqueueChatPrompt(
        options?.current ? seed : { ...seed, newChat: true, autoSend: options?.send !== false },
      )
    },
    [
      paneId,
      chatPromptNonceRef,
      enqueueChatPrompt,
      workspaceActions,
      workspaceStore,
      setWorkspaceDockExpanded,
    ],
  )

  const openInChat = useCallback(
    (
      href: string,
      options?: { forceOpen?: boolean; mode?: 'mention' | 'text'; filePaths?: string[] },
    ) => {
      if (href)
        openAgentChatWithPrompt(href, {
          current: true,
          mode: options?.mode ?? 'mention',
          filePaths: options?.filePaths,
          send: false,
        })
    },
    [openAgentChatWithPrompt],
  )

  return {
    enterScopeInTab,
    enterScope,
    dockAgentToSidebar,
    openConversationInNewTab,
    copyLink,
    enqueueChatPrompt,
    consumeChatPrompt,
    consumeBotPrompt,
    openInChat,
    openAgentChatWithPrompt,
  }
}

export type WorkspaceScopeActionsResult = ReturnType<typeof useWorkspaceScopeActions>
