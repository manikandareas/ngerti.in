import { useCallback, useEffect } from 'react'
import { api } from '../../api'
import { githubRef } from '../../components/agent/panel/githubRefs'
import { useStableCallback } from '../../hooks/useStableCallback'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { appPathForExternalLink } from '../../lib/external-link'
import { runtimeFilePathFromHref } from '../../lib/runtimeFileLink'
import { isAppWebUrl } from '../../lib/webBaseUrl'
import { usesWorkspaceClient } from '../../workspace-client'
import { useChatLinkMenuActions } from './useChatLinkMenuActions'

import { useBoundChatLinks } from './useBoundChatLinks.ts'
import type { Args } from './useBoundChatLinks.ts'

let openedWorkspaceEntry = false

export function useWorkspaceChatLinks(a: Args) {
  const {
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
  } = useBoundChatLinks(a)

  // Unified policy for opening a link from a clickable surface (e.g. an
  // architecture node): ANY URL on our own web origin is one of the app's own pages, so it
  // ALWAYS opens in-app through the deep-link resolver (precise nav → section
  // nav → seed into chat) and NEVER bounces through the external browser. A
  // provider URL pointing into a bound resource opens its in-app page; anything
  // else opens externally.
  const openNodeLink = useCallback(
    (url: string) => {
      const trimmed = url.trim()
      const parsed = isAppWebUrl(trimmed)
      const inApp = trimmed.startsWith('/teams/') || parsed !== null

      if (inApp) {
        openAppOpenDeepLink({
          path: parsed ? `${parsed.pathname}${parsed.search}` : trimmed,
          url: parsed ? parsed.toString() : trimmed,
        })

        return
      }
      if (openBoundProviderLinkFromChat(trimmed)) return
      openExternalLink(trimmed)
    },
    [openAppOpenDeepLink, openBoundProviderLinkFromChat, openExternalLink],
  )

  // Chat-link policy: a PR/issue badge and other web links open in the built-in
  // browser; an app URL on our own origin stays in-app (exact path or deep-link
  // fallback); a bare file path opens in Files.
  const openNgertiinLinkFromChat = useCallback(
    (href: string, beside = false): boolean => {
      if (githubRef(href)) return openBrowserLink(href.trim(), beside)
      if (openNgertiinLinkInNewTab(href, beside)) return true
      if (beside) return false
      if (openBoundProviderLinkFromChat(href)) return true
      const filePath = runtimeFilePathFromHref(href)

      if (filePath && teamId) {
        return openNgertiinLinkInNewTab(
          pageLocationForNavigation(
            emptyNavigation({ kind: 'team', teamId }, 'team.files', { filter: filePath }),
          ).href,
        )
      }
      const parsed = isAppWebUrl(href.trim())

      if (!parsed || !parsed.pathname.startsWith('/teams/')) return openBrowserLink(href.trim())
      openAppOpenDeepLink({
        path: `${parsed.pathname}${parsed.search}`,
        url: parsed.toString(),
      })

      return true
    },
    [
      openAppOpenDeepLink,
      openBoundProviderLinkFromChat,
      openBrowserLink,
      openNgertiinLinkInNewTab,
      teamId,
    ],
  )

  // GitHub badges open browser tabs; other providers retain their native pages.
  // ⌘-click is the explicit system-browser escape hatch.
  const openSessionResource = useCallback(
    (url: string, external: boolean) => {
      if (external || !teamId) {
        openExternalLink(url)

        return
      }
      if (githubRef(url)) {
        openBrowserLink(url)

        return
      }
      const path =
        appPathForExternalLink(url, teamId, boundResources) ??
        pageLocationForNavigation(
          emptyNavigation({ kind: 'team', teamId }, 'team.browser', { browserUrl: url }),
        ).href

      openNgertiinLinkInNewTab(path)
    },
    [boundResources, openBrowserLink, openExternalLink, openNgertiinLinkInNewTab, teamId],
  )

  // A link menu's event handlers must see current routing, not invalidate
  // every MessageResponse when a workspace tab changes.
  const stableOpenNgertiinLinkFromChat = useStableCallback(openNgertiinLinkFromChat)
  const stableOpenNgertiinLinkInNewTab = useStableCallback(openNgertiinLinkInNewTab)
  const chatLinkMenuActions = useChatLinkMenuActions({
    teamId,
    copyLink,
    openExternalLink,
    openNgertiinLinkFromChat: stableOpenNgertiinLinkFromChat,
    openNgertiinLinkInNewTab: stableOpenNgertiinLinkInNewTab,
  })

  // Props rooted in `tabs`/`activeTab` churn every poll; one unstable prop
  // re-renders every memoized pane.
  const stableDockAgentToSidebar = useStableCallback(dockAgentToSidebar)
  const stableOpenNodeLink = useStableCallback(openNodeLink)
  const stableOpenSessionResource = useStableCallback(openSessionResource)
  const stableOpenPlanInChat = useStableCallback(openPlanInChat)
  const stableOpenConversationHere = useStableCallback(openConversationHere)
  const stableEnterCluster = useStableCallback((params: Parameters<typeof enterCluster>[0]) => {
    void enterCluster(params)
  })
  const stableOpenInChat = useStableCallback(openInChat)
  const stableOpenAgentChatWithPrompt = useStableCallback(openAgentChatWithPrompt)

  // Deep links that arrive before this listener exists (cold start, or any
  // moment between remounts) stay queued in the main process and are re-sent
  // until this handler acks one — attaching is all this side has to do.
  useEffect(() => {
    if (!paneActive) return
    if (usesWorkspaceClient && teamsLoaded && !openedWorkspaceEntry) {
      openedWorkspaceEntry = true
      const { href, pathname, search } = window.location

      if (pathname.startsWith('/teams/'))
        openAppOpenDeepLink({ path: pathname + search, url: href })
    }

    return api.onAppOpenDeepLink(openAppOpenDeepLink)
  }, [paneActive, teamsLoaded, openAppOpenDeepLink])

  return {
    chatLinkMenuActions,
    openNgertiinLinkFromChat,
    stableDockAgentToSidebar,
    stableOpenNgertiinLinkFromChat,
    stableOpenNodeLink,
    stableOpenSessionResource,
    stableOpenPlanInChat,
    stableOpenConversationHere,
    stableEnterCluster,
    stableOpenInChat,
    stableOpenAgentChatWithPrompt,
  }
}

export type WorkspaceChatLinksResult = ReturnType<typeof useWorkspaceChatLinks>
