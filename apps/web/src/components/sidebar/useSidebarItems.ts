import { useState } from 'react'
import { useChiefSetup } from './useChiefSetup'
import { useRowConfirms } from './row-confirms'
import { useProjectRows } from './section-actions'
import { teamSections } from './sections-services'
import { settingsBackTarget } from './types'
import { useSidebarChrome } from './use-sidebar-chrome'
import { useSidebarChats, useSidebarCrdSections } from './use-sidebar-data'
import { useSidebarFavorites } from './use-sidebar-favorites'
import { useInboxBadge } from './use-inbox-badge'
import { useSidebarMode } from './useSidebarMode'
import { sectionsFor, sidebarView } from './view'
import type { ItemMenuRequest, SidebarProps } from './types'

export function useSidebarItems({
  scope,
  active,
  agentSessionId = null,
  chatShown = true,
  onChatArchived,
  currentHref = null,
  onSelect,
  onOpenPath,
  onOpenKey,
  scopeChipForPath,
  kubeconfigContext = null,
  user,
  onLogout,
  grafanaInstance,
  teamSegment,
  identitySegment,
  repositoryNav,
  canGoBack = false,
  canGoForward = false,
  history,
  onBack,
  onForward,
  onSidebarBack,
  hierarchy,
  onOpenComputers,
  onOpenSettings,
  onOpenMyPreferences,
  onOpenUserSettings,
  onOpenShortcutsHelp,
  onSearch,
  onCreateTeam,
  pendingInvitations = [],
  onAcceptInvitation,
  onRejectInvitation,
  rootIntegrations,
  rootIntegrationsLoading = false,
  connectorsOpen = false,
  collapsed = false,
  onToggleCollapse,
  dynamicNavigation = false,
  chatNavKeysLive = false,
}: SidebarProps) {
  const [renameTarget, setRenameTarget] = useState<{ sessionId: string; title: string } | null>(
    null,
  )
  const teamId = scope.teamId
  const [chiefTarget, setChiefTarget] = useState<string | null | undefined>(null)
  const chief = useChiefSetup(teamId)
  const [sidebarPage] = useSidebarMode(teamId, agentSessionId)
  const inboxCount = useInboxBadge(teamId)
  const chrome = useSidebarChrome({ teamId, collapsed })
  const { width, dragging, setDragging, peek, setPeek } = chrome
  const { agentSessions, chatItems, newChatActive, archiveChat, unlinkChat, archivingIds } =
    useSidebarChats({
      teamId,
      agentSessionId,
      chatShown,
      onArchived: onChatArchived,
      onBotArchiveSelect: chatShown && sidebarPage === 0 ? onSelect : undefined,
    })
  const teamScope = { kind: 'team' as const, teamId }
  const navigationScope = dynamicNavigation ? scope : teamScope
  const customResourceTypeSections = useSidebarCrdSections({
    scope: navigationScope,
    kubeconfigContext: dynamicNavigation ? kubeconfigContext : null,
    active,
  })
  const sections = dynamicNavigation
    ? sectionsFor(
        scope,
        active,
        grafanaInstance,
        repositoryNav,
        rootIntegrations,
        rootIntegrationsLoading,
        chatItems,
        customResourceTypeSections,
      )
    : teamSections(rootIntegrations, rootIntegrationsLoading, chatItems)
  const view = dynamicNavigation
    ? sidebarView(scope, active, grafanaInstance, repositoryNav)
    : { key: `team:${teamId}`, level: 0 }
  const teamView = view.level === 0
  const settingsBack = dynamicNavigation ? settingsBackTarget(scope, active) : null
  const { favoriteMatch, canFavorite, toggleFavorite, favoriteItems, botPins } =
    useSidebarFavorites({
      userId: user?.id ?? '',
      teamId,
      teamView,
      sections,
      currentHref,
      scopeChipForPath,
      onOpenPath,
      onOpenKey,
    })
  const [snooze, setSnooze] = useState<ItemMenuRequest['item']>()
  const [until, setUntil] = useState('')
  const [itemMenu, setItemMenu] = useState<ItemMenuRequest | null>(null)
  const confirms = useRowConfirms(teamId, archiveChat)
  const projects = useProjectRows(teamId, onSelect, chrome.toggleGroup)

  return {
    scope,
    active,
    agentSessionId,
    chatShown,
    onSelect,
    onOpenKey,
    user,
    onLogout,
    teamSegment,
    identitySegment,
    canGoBack,
    canGoForward,
    history,
    onBack,
    onForward,
    onSidebarBack,
    hierarchy,
    onOpenComputers,
    onOpenSettings,
    onOpenMyPreferences,
    onOpenUserSettings,
    onOpenShortcutsHelp,
    onSearch,
    onCreateTeam,
    pendingInvitations,
    onAcceptInvitation,
    onRejectInvitation,
    connectorsOpen,
    collapsed,
    onToggleCollapse,
    dynamicNavigation,
    chatNavKeysLive,
    renameTarget,
    setRenameTarget,
    teamId,
    chiefTarget,
    setChiefTarget,
    chief,
    inboxCount,
    chrome,
    width,
    dragging,
    setDragging,
    peek,
    setPeek,
    agentSessions,
    chatItems,
    newChatActive,
    archiveChat,
    unlinkChat,
    archivingIds,
    teamScope,
    sections,
    view,
    teamView,
    settingsBack,
    favoriteMatch,
    canFavorite,
    toggleFavorite,
    favoriteItems,
    botPins,
    snooze,
    setSnooze,
    until,
    setUntil,
    itemMenu,
    setItemMenu,
    confirms,
    projects,
  }
}
