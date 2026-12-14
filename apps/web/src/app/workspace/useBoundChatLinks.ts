import { useCallback, useMemo } from 'react'
import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import {
  appPathForExternalLink,
  isBindableGithubLink,
  isBindableLinearLink,
} from '../../lib/external-link'
import { mergeIfChanged } from '../../lib/mergeIfChanged'
import { useWorkspacePane } from './WorkspacePaneContext'
import type { WorkspaceAccountsResult } from './useWorkspaceAccounts'
import type { WorkspaceActiveTabResult } from './useWorkspaceActiveTab'
import type { WorkspaceAgentLinksResult } from './useWorkspaceAgentLinks'
import type { WorkspaceBreadcrumbResult } from './useWorkspaceBreadcrumb'
import type { WorkspaceClusterEntryResult } from './useWorkspaceClusterEntry'
import type { WorkspaceInvitationsResult } from './useWorkspaceInvitations'
import type { WorkspaceLinkOpenersResult } from './useWorkspaceLinkOpeners'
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
import type { BoundResources } from '../../lib/external-link'

export type Args = WorkspaceProps &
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
  WorkspaceToolbarResult &
  WorkspaceLinkOpenersResult

export function useBoundChatLinks(a: Args) {
  const paneActive = useWorkspacePane()?.active ?? true
  const {
    dockAgentToSidebar,
    openInChat,
    openAgentChatWithPrompt,
    openPlanInChat,
    enterCluster,
    openConversationHere,
    openNgertiinLinkInNewTab,
    openAppOpenDeepLink,
    copyLink,
    teamId,
    teamsLoaded,
    accountsByTeam,
    setAccountsByTeam,
    githubInstallationsByTeam,
    setGithubInstallationsByTeam,
    grafanaInstancesByTeam,
  } = a
  const githubInstallations = teamId ? githubInstallationsByTeam[teamId] : undefined
  const accounts = teamId ? accountsByTeam[teamId] : undefined
  const grafanaInstances = teamId ? grafanaInstancesByTeam[teamId] : undefined
  const boundResources = useMemo<BoundResources>(
    () => ({
      github: githubInstallations ?? [],
      grafana: grafanaInstances ?? [],
      aws: accounts?.aws ?? [],
      gcp: accounts?.gcp ?? [],
      cloudflare: accounts?.cloudflare ?? [],
      linear: accounts?.linear ?? [],
    }),
    [accounts, githubInstallations, grafanaInstances],
  )

  const openExternalLink = useCallback((url: string) => {
    void api.appOpenExternal(url).catch(() => toast.error(t('Failed to open link')))
  }, [])

  const openBrowserLink = useCallback(
    (url: string, beside = false): boolean => {
      if (!teamId || !/^https?:\/\//i.test(url)) return false

      return openNgertiinLinkInNewTab(
        pageLocationForNavigation(
          emptyNavigation({ kind: 'team', teamId }, 'team.browser', { browserUrl: url }),
        ).href,
        beside,
      )
    },
    [openNgertiinLinkInNewTab, teamId],
  )

  // A provider link carries the provider's own ids, not Ngertiin's: the bound
  // installation / instance / account the URL points into is what names the
  // in-app page. Anything not bound stays in the browser.
  const openBoundProviderLinkFromChat = useCallback(
    (href: string): boolean => {
      if (!teamId) return false

      const openResolved = (bound: BoundResources): boolean => {
        const path = appPathForExternalLink(href, teamId, bound)

        return path !== null && openNgertiinLinkInNewTab(path)
      }

      if (openResolved(boundResources)) return true
      if (!isBindableGithubLink(href) && !isBindableLinearLink(href)) return false

      // A cache miss may just be a stale cache (installation/workspace bound
      // after the sidebar loaded), so confirm against the backend before
      // giving up.
      void (async () => {
        try {
          if (isBindableGithubLink(href)) {
            const installations = await api.atlasListGithubInstallations(teamId)

            setGithubInstallationsByTeam((prev) => mergeIfChanged(prev, teamId, installations))
            if (openResolved({ ...boundResources, github: installations })) return
          } else {
            const workspaces = await api.atlasListLinearWorkspaces(teamId)

            setAccountsByTeam((prev) => {
              const cur = prev[teamId]

              return cur ? { ...prev, [teamId]: { ...cur, linear: workspaces } } : prev
            })
            if (openResolved({ ...boundResources, linear: workspaces })) return
          }
        } catch {
          // Resolution is best-effort. The original URL remains usable.
        }
        if (!openBrowserLink(href)) openExternalLink(href)
      })()

      // Claim the click immediately while resolution runs so the anchor's
      // target=_blank fallback cannot race an internal navigation.
      return true
    },
    [
      boundResources,
      openBrowserLink,
      openExternalLink,
      openNgertiinLinkInNewTab,
      setAccountsByTeam,
      setGithubInstallationsByTeam,
      teamId,
    ],
  )
  return {
    paneActive,
    dockAgentToSidebar,
    openInChat,
    openAgentChatWithPrompt,
    openPlanInChat,
    enterCluster,
    openConversationHere,
    openNgertiinLinkInNewTab,
    openAppOpenDeepLink,
    copyLink,
    teamId,
    teamsLoaded,
    boundResources,
    openExternalLink,
    openBrowserLink,
    openBoundProviderLinkFromChat,
  }
}
