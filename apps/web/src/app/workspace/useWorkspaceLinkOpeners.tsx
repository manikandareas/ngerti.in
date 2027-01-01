import { useCallback, useEffect } from 'react'

import { hydrateNavigationCredentialState } from '../../app/accountScopes'
import { scopeChip } from '../../app/scopeChip'
import {
  createWorkspaceTab,
  createWorkspaceTabFromNavigation,
  pageLocationForTab,
  retargetWorkspaceTabToNavigation,
  tabOpenedFrom,
} from '../../app/workspaceTabFactory'
import {
  navigationFromAppPath,
  pageLocationForNavigation,
  teamIdFromAppPath,
} from '../../lib/appRoutes'
import { isConnectorsPage } from '../../lib/connectorScopeCrumb'
import { requestArtifactOpen } from '../../lib/sessionArtifacts'
import { isTeamId } from '../../lib/teamId'
import { isAppWebUrl, toAbsoluteAtlasUrl } from '../../lib/webBaseUrl'
import { settingsLinkTarget, settingsSectionForPage } from '../../views/settings/settingsNav'

import { workMode } from './code/workMode'
import { navigationForLink } from './linkNavigation'
import { messageBot } from './messageBot'
import { selectActiveTab, selectCurrentBucket, selectScope } from './store/workspaceState'
import { useProjectLink } from './useProjectLink'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { WorkspaceAccountsResult } from './useWorkspaceAccounts'
import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceAgentLinksResult } from './useWorkspaceAgentLinks'
import type { WorkspaceBreadcrumbResult } from './useWorkspaceBreadcrumb'
import type { WorkspaceClusterEntryResult } from './useWorkspaceClusterEntry'
import type { WorkspaceInvitationsResult } from './useWorkspaceInvitations'
import type { WorkspaceNamespacesResult } from './useWorkspaceNamespaces'
import type { WorkspaceScopeActionsResult } from './useWorkspaceScopeActions'
import type { WorkspaceShellStateResult } from './useWorkspaceShellState'
import type { WorkspaceSidebarNavResult } from './useWorkspaceSidebarNav'
import type { WorkspaceTabSyncResult } from './useWorkspaceTabSync'
import type { WorkspaceTakeoverResult } from './useWorkspaceTakeover'
import type { WorkspaceTeamResourcesResult } from './useWorkspaceTeamResources'
import type { WorkspaceTeamsResult } from './useWorkspaceTeams'
import type { WorkspaceToolbarResult } from './useWorkspaceToolbar'
import type { WorkspaceProps } from './workspaceProps'
import type { AppOpenDeepLinkPayload } from '../../api'

type Args = WorkspaceProps &
  WorkspaceShellStateResult &
  WorkspaceActiveTabResult &
  WorkspaceTabSyncResult &
  WorkspaceTeamsResult &
  WorkspaceInvitationsResult &
  WorkspaceTeamResourcesResult &
  WorkspaceNamespacesResult &
  WorkspaceAccountsResult &
  WorkspaceScopeActionsResult &
  WorkspaceAgentLinksResult &
  WorkspaceTakeoverResult &
  WorkspaceClusterEntryResult &
  WorkspaceSidebarNavResult &
  WorkspaceBreadcrumbResult &
  WorkspaceToolbarResult

export function useWorkspaceLinkOpeners(a: Args) {
  const {
    accountsByTeam,
    databaseConnectionsByTeam,
    workspaceStore,
    workspaceActions,
    updateTab,
    updateActiveTab,
    accounts,
    openInChat,
    openConversationInNewTab,
    openSettingsSection,
    setSettingsOpen,
    teams,
  } = a
  const openProjectLink = useProjectLink(a)
  const pane = useWorkspacePane()
  const openSessionBeside = pane?.openSessionBeside
  const paneId = pane?.paneId
  const registerLinkOpener = pane?.registerLinkOpener

  const newTab = useCallback(() => {
    const teamId = selectScope(workspaceStore.getState())?.teamId

    if (!teamId) return
    workspaceActions.openTab(createWorkspaceTab(teamId), { openDock: true })
  }, [workspaceActions, workspaceStore])

  const openNgertiinLinkInNewTab = useCallback(
    (href: string, beside = false): boolean => {
      const url = isAppWebUrl(href.trim())

      if (!url?.pathname.startsWith('/teams/')) return false

      if (openProjectLink(url)) return true
      const navigation = navigationForLink(url)

      if (!navigation) return false
      const settingsTarget = settingsLinkTarget(
        navigation,
        teams.map((team) => team.id),
      )

      // A Settings page opens in the link's own team, never the one on screen.
      if (settingsTarget === null) return false
      if (settingsTarget) {
        if (settingsTarget.teamId !== selectScope(workspaceStore.getState())?.teamId) {
          workspaceActions.openTeamTab(settingsTarget.teamId)
        }
        openSettingsSection(settingsTarget.section, settingsTarget.filter)

        return true
      }
      // Everything else opens in the workspace, which Settings covers while it is open:
      // a computer's Open desktop there would otherwise open out of sight.
      setSettingsOpen(false)

      const chats = navigation.active === 'team.chats'
      const teamId = navigation.scope.teamId

      // Code has a task panel of its own. A personal display or Box opened from
      // Computers must not be mounted in an invisible conversation dock.
      const desktopFromCode =
        navigation.active === 'team.desktop' && paneId && workMode(teamId, paneId).mode === 'code'

      if (chats || desktopFromCode || isConnectorsPage(navigation.scope, navigation.active)) {
        const current = selectScope(workspaceStore.getState())?.teamId

        if (!teams.some((team) => team.id === teamId)) return false
        if (chats) {
          if (teamId === current) workspaceActions.openBotChat(teamId)
          else workspaceActions.switchTeam(teamId)
        } else {
          if (teamId !== current) workspaceActions.openTeamTab(teamId)
          workspaceActions.openMainPage(teamId, (tab) =>
            retargetWorkspaceTabToNavigation(tab, navigation),
          )
          if (desktopFromCode) workspaceActions.setDockOpen(false)
        }

        return true
      }

      // An artifact link opens its conversation, which then opens the artifact
      // beside it, once it has loaded for someone allowed to read it.
      if (
        navigation.active === 'team.agent' &&
        navigation.agentSessionId &&
        navigation.agentArtifact
      ) {
        requestArtifactOpen(
          navigation.agentSessionId,
          navigation.agentArtifact.artifactId,
          navigation.agentArtifact.version,
        )
      }
      if (beside) {
        const sessionId = navigation.active === 'team.agent' ? navigation.agentSessionId : null

        // Message text is untrusted: a malformed team id falls back to the pane's team.
        const teamId = isTeamId(navigation.scope.teamId) ? navigation.scope.teamId : undefined

        return Boolean(sessionId && openSessionBeside?.(sessionId, teamId))
      }
      if (navigation.active === 'team.agent') {
        if (navigation.agentSessionId) {
          openConversationInNewTab(navigation.agentSessionId, navigation.scope.teamId)
        } else if (navigation.scope.teamId && isTeamId(navigation.scope.teamId)) {
          if (paneId) messageBot(navigation.scope.teamId, paneId, workspaceActions)
          else workspaceActions.openBotChat(navigation.scope.teamId)
        }

        return true
      }

      const hydratedNavigation = hydrateNavigationCredentialState(navigation, accountsByTeam)
      const targetHref = pageLocationForNavigation(hydratedNavigation).href
      const state = workspaceStore.getState()
      const existing = selectCurrentBucket(state).tabs.find(
        (item) => pageLocationForTab(item).href === targetHref,
      )

      if (existing) {
        updateTab(existing.id, (tab) => retargetWorkspaceTabToNavigation(tab, hydratedNavigation))
        workspaceActions.activateTab(existing.id)
        workspaceActions.setDockOpen(true)

        return true
      }
      const tab = tabOpenedFrom(
        selectActiveTab(state),
        createWorkspaceTabFromNavigation(hydratedNavigation),
      )

      workspaceActions.openTab(tab, { replaceLoneFreshTab: true, openDock: true })

      return true
    },
    [
      openProjectLink,
      paneId,
      accountsByTeam,
      openConversationInNewTab,
      openSessionBeside,
      openSettingsSection,
      setSettingsOpen,
      teams,
      updateTab,
      workspaceActions,
      workspaceStore,
    ],
  )

  // The window asks only the focused pane to open a link from outside the workspace.
  useEffect(
    () => (paneId ? registerLinkOpener?.(paneId, openNgertiinLinkInNewTab) : undefined),
    [openNgertiinLinkInNewTab, paneId, registerLinkOpener],
  )

  const openAppOpenDeepLink = useCallback(
    (payload: AppOpenDeepLinkPayload) => {
      if (openNgertiinLinkInNewTab(payload.path)) return

      const teamId = teamIdFromAppPath(payload.path)

      if (teamId) workspaceActions.openTeamTab(teamId)
      else openInChat(payload.url, { forceOpen: true })
    },
    [openInChat, openNgertiinLinkInNewTab, workspaceActions],
  )

  const scopeChipForPath = useCallback(
    (href: string) => {
      const navigation = navigationFromAppPath(href)

      if (!navigation) return null

      return scopeChip(
        navigation.scope,
        accounts,
        databaseConnectionsByTeam[navigation.scope.teamId] ?? [],
        null,
      )
    },
    [accounts, databaseConnectionsByTeam],
  )

  // Favorites captured from a tab (href entries) get the same shortcut
  // semantics as key entries: the deep-link resolver reuses or opens a tab,
  // then the favorite's name is stamped onto whichever tab now shows that page.
  const onSidebarOpenPath = useCallback(
    (href: string, favoriteLabel: string, newTab: boolean) => {
      const favoriteTitle = { title: favoriteLabel, href }
      // A plain click retargets the current tab, matching how every other
      // sidebar row behaves. Paths the route table can't parse fall through to
      // the deep-link resolver, which knows the remaining tricks.
      const navigation = !newTab ? navigationFromAppPath(href) : null

      if (
        navigation &&
        navigation.active !== 'team.chats' &&
        !settingsSectionForPage(navigation.active) &&
        !isConnectorsPage(navigation.scope, navigation.active)
      ) {
        const hydrated = hydrateNavigationCredentialState(navigation, accountsByTeam)

        updateActiveTab((tab) => ({
          ...retargetWorkspaceTabToNavigation(tab, hydrated),
          favoriteTitle,
        }))

        return
      }
      openAppOpenDeepLink({ path: href, url: toAbsoluteAtlasUrl(href) })
      workspaceActions.mapTabs((tab) =>
        pageLocationForTab(tab).href === href ? { ...tab, favoriteTitle } : tab,
      )
    },
    [accountsByTeam, openAppOpenDeepLink, updateActiveTab, workspaceActions],
  )

  return {
    newTab,
    openNgertiinLinkInNewTab,
    openAppOpenDeepLink,
    scopeChipForPath,
    onSidebarOpenPath,
  }
}

export type WorkspaceLinkOpenersResult = ReturnType<typeof useWorkspaceLinkOpeners>
