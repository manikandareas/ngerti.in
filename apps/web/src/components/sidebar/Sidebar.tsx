import clsx from 'clsx'
import { Archive, Columns3, House, Inbox, Plus, Store } from 'lucide-react'
import { memo, useLayoutEffect, useMemo, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'
import { RenameConversationDialog } from '../agent/panel/ConversationTitleEditor'
import { openBotChannel } from '../channels/botChannel'
import { SIDEBAR_PANEL_PADDING_CLASS } from '../SidebarNavItem'

import { isChatSection, withChatSections, withSectionActions } from './chat-sections'
import { SidebarHeaderBar } from './header'
import { ChiefSelectionDialog } from './ChiefSelectionDialog'
import { useChiefSetup } from './useChiefSetup'
import { triage } from './codeTriage'
import { AppAlertDialog } from '../ui/alert-dialog'
import { SidebarItemContextMenu } from './item-context-menu'
import { SidebarBackControl, SidebarNavStack } from './nav-stack'
import { SidebarIdentitySelector } from './parts'
import { RowButton } from './project-actions'
import { useRowConfirms } from './row-confirms'
import { chatSectionActions, useProjectRows } from './section-actions'
import { SidebarSectionList } from './sections-list'
import { teamSections } from './sections-services'
import { CodeSidebar } from './CodeSidebar'
import { ModeTitle } from './ModeTitle'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { getsCodeUpdates, watchStamp } from '../../app/workspace/code/codeNotices'
import {
  newCodeDraft,
  setWorkMode,
  taskMode,
  useWorkTarget,
  workMode,
} from '../../app/workspace/code/workMode'
import { SidebarFooter } from './SidebarFooter'
import { setSidebarMode } from './sidebarModeStore'
import { settingsBackTarget } from './types'
import { useChatNavKeys } from './use-chat-nav-keys'
import { useSidebarChrome } from './use-sidebar-chrome'
import { useSidebarChats, useSidebarCrdSections } from './use-sidebar-data'
import { useSidebarFavorites } from './use-sidebar-favorites'
import { useInboxBadge } from './use-inbox-badge'
import { useSidebarMode } from './useSidebarMode'
import { sectionsFor, sidebarView } from './view'

import type { ItemMenuRequest, Section, SidebarProps } from './types'

export const Sidebar = memo(function Sidebar({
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
  const openBot = (botId: string) => {
    setSidebarMode(teamId, 0)
    closeDrawer()
    if (chief?.chiefBotId === botId && chief.dmChannelId)
      return onSelect('agent-session:' + chief.dmChannelId)

    return openBotChannel(teamId, botId, onSelect)
  }
  const paneId = usePaneId()
  const { mode: resolved, state } = useWorkTarget(teamId, paneId, agentSessionId, !chatShown)
  const mode = resolved ?? state.mode
  const codeKeys = useMemo(
    () =>
      new Set(
        agentSessions
          .filter((row) => taskMode(row) === 'code')
          .map((row) => 'agent-session:' + row.sessionId),
      ),
    [agentSessions],
  )
  const codeItems = useMemo(
    () => (chatItems ?? []).filter((item) => codeKeys.has(item.key) && !item.botNested),
    [chatItems, codeKeys],
  )
  const renderSections = withChatSections(
    sections.map((section) =>
      section.title === 'Agents'
        ? { ...section, items: section.items.filter((item) => !codeKeys.has(item.key)) }
        : section,
    ),
    openBot,
  )

  useLayoutEffect(() => {
    if (!resolved || !teamView) return
    const saved = workMode(teamId, paneId)

    if (!chatShown) {
      if (active.startsWith('team.')) setWorkMode(teamId, paneId, { mode: 'flow', page: active })

      return
    }
    if (agentSessionId) {
      const projectId = agentSessions.find((row) => row.sessionId === agentSessionId)?.workspace
        ?.projectId

      setWorkMode(
        teamId,
        paneId,
        resolved === 'flow'
          ? { mode: 'flow', flow: agentSessionId, page: undefined }
          : {
              mode: 'code',
              code: agentSessionId,
              ...(projectId && saved.filter && projectId !== saved.filter
                ? { filter: undefined }
                : {}),
            },
      )
    }
  }, [teamView, resolved, teamId, paneId, agentSessionId, chatShown, active, agentSessions])
  const openMode = (target: 'flow' | 'code') => {
    if (target === mode) return
    const id = state[target]
    const row = agentSessions.find((task) => task.sessionId === id && taskMode(task) === target)

    if (target === 'code' && !row && !state.drafts.some((draft) => draft.id === state.draftId))
      newCodeDraft(teamId, paneId, state.filter)
    else setWorkMode(teamId, paneId, { mode: target })
    if (
      target === 'flow' &&
      state.page &&
      [
        'team.home',
        'team.inbox',
        'team.board',
        'team.archived-chats',
        'team.integrations',
      ].includes(state.page)
    )
      selectFlat(state.page)
    else if (row) selectFlat('agent-session:' + row.sessionId)
    else {
      setSidebarMode(teamId, 1)
      selectFlat('team.agent')
    }
  }

  if (dynamicNavigation && teamView && favoriteItems.length > 0) {
    renderSections.splice(1, 0, { title: 'Favorites', items: favoriteItems })
  }
  const sidebarSections = withSectionActions(
    dynamicNavigation
      ? renderSections
      : renderSections.filter((section, index) => index === 0 || isChatSection(section)),
    chatSectionActions(teamId, onSelect),
  )

  const createTask = () => {
    setSidebarMode(teamId, 1)
    if (mode === 'code') newCodeDraft(teamId, paneId, state.filter)
    else setWorkMode(teamId, paneId, { flow: null, page: undefined })
    selectFlat('team.agent')
  }
  const bots = sidebarSections.find((section) => section.title === 'Channels')
  const tasks = sidebarSections.find((section) => section.title === 'Tasks')
  const orderedBots = [...(bots?.items ?? [])].sort((a, b) => {
    const pinned = Number(Boolean(favoriteMatch(b))) - Number(Boolean(favoriteMatch(a)))

    return (
      pinned ||
      (favoriteMatch(a) && favoriteMatch(b)
        ? (botPins?.order.indexOf(a.key) ?? -1) - (botPins?.order.indexOf(b.key) ?? -1)
        : 0)
    )
  })
  const flatSections: Section[] = [
    {
      items: [
        { key: 'team.home', label: t('Home'), icon: House, enabled: true },
        { key: 'team.inbox', label: t('Inbox'), icon: Inbox, enabled: true, badge: inboxCount },
        { key: 'team.board', label: t('Board'), icon: Columns3, enabled: true },
        { key: 'team.archived-chats', label: t('Archive'), icon: Archive, enabled: true },
        {
          key: 'team.integrations',
          label: t('Marketplace'),
          icon: Store,
          enabled: true,
          active: connectorsOpen,
        },
      ],
    },
    ...(dynamicNavigation && favoriteItems.length
      ? [{ title: 'Favorites', items: favoriteItems }]
      : []),
    { ...bots, title: 'Channels', items: orderedBots },
    {
      ...tasks,
      title: 'Tasks',
      action: (
        <RowButton label={t('New task')} onPress={createTask}>
          <Plus className="size-3.5" />
        </RowButton>
      ),
      items: tasks?.items ?? [],
    },
  ]
  const selectFlat = useStableCallback((key: string) => {
    if (teamView && key.startsWith('agent-session:')) {
      if (orderedBots.some((item) => item.key === key)) setSidebarMode(teamId, 0)
      else setSidebarMode(teamId, 1)
    }
    projects.select(key)
    closeDrawer()
  })
  const searchCode = useStableCallback(() => onSearch?.())

  useChatNavKeys(
    teamView ? flatSections : sidebarSections,
    chrome.isGroupCollapsed,
    selectFlat,
    chatNavKeysLive && mode === 'flow',
  )
  const listProps = {
    scope: teamScope,
    active,
    teamView,
    newChatActive,
    archivingIds,
    isGroupCollapsed: chrome.isGroupCollapsed,
    toggleGroup: chrome.toggleGroup,
    favoriteMatch,
    canFavorite,
    toggleFavorite,
    botPins,
    onItemMenu: setItemMenu,
    onSelect: selectFlat,
    onOpenKey,
  }
  const showSidebar = !collapsed || peek

  useSuspendTitlebarDrag(collapsed && peek)
  const closeDrawer = () => {
    if (
      !collapsed &&
      document.documentElement.classList.contains('web-shell') &&
      window.matchMedia('(max-width: 767px)').matches
    )
      onToggleCollapse?.()
  }

  return (
    <>
      <div
        aria-hidden
        className={clsx('workspace-sidebar-spacer flex-shrink-0', !dragging && 't-resize')}
        style={{ width: collapsed ? 0 : width }}
      />
      {collapsed && (
        <div
          className="absolute left-0 top-0 bottom-0 z-30 w-2.5"
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse' && !event.buttons) setPeek(true)
          }}
        />
      )}
      {!collapsed && (
        <button
          type="button"
          className="workspace-sidebar-backdrop hidden fixed inset-0 z-30 bg-black/40"
          aria-label={t('Hide sidebar')}
          onClick={closeDrawer}
        />
      )}
      <aside
        inert={!showSidebar}
        style={{ width, transform: showSidebar ? 'translateX(0)' : 'translateX(-100%)' }}
        data-sidebar-collapsed={collapsed ? 'true' : 'false'}
        data-focus-region={showSidebar ? 'sidebar' : undefined}
        // Closing under a stationary pointer also fires a leave event.
        // Only a fresh movement at the window edge can reopen the sidebar.
        onMouseLeave={(event) => {
          if (collapsed && event.clientX >= width) setPeek(false)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
          if (collapsed && peek) {
            event.preventDefault()
            setPeek(false)
            document
              .querySelector<HTMLElement>(
                '[data-workspace-corner]:not([inert] *, [hidden] *) button[aria-pressed]',
              )
              ?.focus()
          } else closeDrawer()
        }}
        className={clsx(
          'sidebar-surface absolute left-0 top-0 bottom-0 z-40 flex flex-col overflow-hidden',
          'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          !dragging && 't-resize',
          showSidebar ? 'pointer-events-auto' : 'pointer-events-none',
          // Lift the panel off the content while it floats; docked it sits flush.
          collapsed && peek && 'is-floating shadow-2xl rounded-r-xl',
        )}
      >
        <>
          {!collapsed && (
            <div
              onMouseDown={() => setDragging(true)}
              className={clsx(
                'workspace-sidebar-resize absolute right-0 top-[55px] bottom-3 w-0.5 cursor-col-resize z-10',
                dragging ? 'bg-action-primary/30' : 'hover:bg-state-hover',
              )}
            />
          )}
          <SidebarHeaderBar
            collapsed={collapsed}
            onToggleCollapse={onToggleCollapse}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onBack={onBack}
            onForward={onForward}
            history={history}
            chatOf={(id) => agentSessions.find((chat) => chat.sessionId === id)}
            onSearch={mode === 'code' ? undefined : onSearch}
          />
          {teamView && (
            <ModeTitle
              mode={mode}
              attention={
                codeItems.some((item) => item.dot === 'waiting') ||
                agentSessions.some((task) => getsCodeUpdates(task) && !!watchStamp(task))
              }
              change={openMode}
              create={createTask}
            />
          )}
          {teamView && mode === 'code' ? (
            <CodeSidebar
              key={teamId + paneId}
              teamId={teamId}
              paneId={paneId}
              items={codeItems}
              sessions={agentSessions}
              select={selectFlat}
              menu={setItemMenu}
              search={onSearch ? searchCode : undefined}
              live={chatNavKeysLive}
              sessionId={agentSessionId}
            />
          ) : teamView ? (
            <nav
              onScroll={chrome.handleNavScroll}
              className="workspace-flat-sidebar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 scrollbar-thin scrollbar-overlay"
            >
              <SidebarSectionList {...listProps} compactRows sections={flatSections} />
            </nav>
          ) : (
            <nav
              onScroll={chrome.handleNavScroll}
              className={clsx(
                SIDEBAR_PANEL_PADDING_CLASS,
                'flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin scrollbar-overlay',
                'border-t border-transparent transition-colors duration-200 data-[scrolled]:border-line-control/60',
              )}
            >
              <SidebarNavStack viewKey={view.key} level={view.level}>
                {dynamicNavigation && !settingsBack && onSidebarBack && (
                  <SidebarBackControl hierarchy={hierarchy} onBack={() => onSidebarBack()} />
                )}
                <SidebarSectionList {...listProps} sections={sidebarSections} />
              </SidebarNavStack>
            </nav>
          )}
          {dynamicNavigation &&
            identitySegment &&
            (scope.kind === 'aws-account' || scope.kind === 'gcp-project') && (
              <div className="px-3.5 pt-2.5 pb-3.5 titlebar-no-drag border-t border-line-control/60">
                <SidebarIdentitySelector scope={scope} segment={identitySegment} />
              </div>
            )}
        </>
        <SidebarFooter
          {...{
            teamSegment,
            onOpenComputers,
            onOpenSettings,
            onOpenMyPreferences,
            onCreateTeam,
            user,
            onOpenUserSettings,
            onLogout,
            pendingInvitations,
            onAcceptInvitation,
            onRejectInvitation,
            onOpenShortcutsHelp,
          }}
        />
      </aside>
      {renameTarget && (
        <RenameConversationDialog
          key={renameTarget.sessionId}
          {...renameTarget}
          teamId={teamId}
          onClose={() => setRenameTarget(null)}
        />
      )}
      {confirms.dialogs}
      {chiefTarget !== null && (
        <ChiefSelectionDialog
          teamId={teamId}
          target={chiefTarget}
          onClose={() => setChiefTarget(null)}
        />
      )}
      {snooze && (
        <AppAlertDialog
          open
          title={t('Snooze until…')}
          description={
            <input
              type="datetime-local"
              value={until}
              aria-label={t('Wake time')}
              onChange={(event) => setUntil(event.target.value)}
              className="mt-2 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-primary"
            />
          }
          confirmLabel={t('Snooze')}
          onClose={() => setSnooze(undefined)}
          onConfirm={async () => {
            const value = Date.parse(until)

            if (!Number.isFinite(value) || value <= Date.now())
              throw new Error(t('Choose a future time.'))
            await triage(teamId, [
              { item: snooze, changes: { snoozedUntil: new Date(value).toISOString() } },
            ])
          }}
        />
      )}
      {itemMenu && (
        <SidebarItemContextMenu
          onCustomSnooze={(item) => {
            setUntil('')
            setSnooze(item)
          }}
          menu={itemMenu}
          onChangeChief={setChiefTarget}
          teamId={teamId}
          onClose={() => setItemMenu(null)}
          canFavorite={canFavorite}
          favoriteMatch={favoriteMatch}
          toggleFavorite={toggleFavorite}
          archiveChat={archiveChat}
          {...confirms.menuProps}
          unlinkChat={unlinkChat}
          renameChat={(sessionId, title) => setRenameTarget({ sessionId, title })}
        />
      )}
    </>
  )
})
