import { Archive, Library, Columns3, House, Inbox, Plus, Store } from 'lucide-react'
import { useLayoutEffect, useMemo } from 'react'
import { useStableCallback } from '../../hooks/useStableCallback'
import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'
import { openBotChannel } from '../channels/botChannel'
import { isChatSection, withChatSections, withSectionActions } from './chat-sections'
import { RowButton } from './project-actions'
import { chatSectionActions } from './section-actions'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import {
  newCodeDraft,
  setWorkMode,
  taskMode,
  useWorkTarget,
  workMode,
} from '../../app/workspace/code/workMode'
import { setSidebarMode } from './sidebarModeStore'
import { useChatNavKeys } from './use-chat-nav-keys'
import type { Section, SidebarProps } from './types'

import { useSidebarItems } from './useSidebarItems.ts'

function useSidebarModes(items: ReturnType<typeof useSidebarItems>) {
  const {
    active,
    agentSessionId,
    chatShown,
    onSelect,
    onOpenKey,
    onSearch,
    connectorsOpen,
    collapsed,
    onToggleCollapse,
    dynamicNavigation,
    chatNavKeysLive,
    teamId,
    chief,
    inboxCount,
    chrome,
    peek,
    agentSessions,
    chatItems,
    newChatActive,
    archivingIds,
    teamScope,
    sections,
    teamView,
    favoriteMatch,
    canFavorite,
    toggleFavorite,
    favoriteItems,
    botPins,
    setItemMenu,
    projects,
  } = items

  const closeDrawer = () => {
    if (
      !collapsed &&
      document.documentElement.classList.contains('web-shell') &&
      window.matchMedia('(max-width: 767px)').matches
    )
      onToggleCollapse?.()
  }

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
  if (dynamicNavigation && teamView && favoriteItems.length > 0) {
    renderSections.splice(1, 0, { title: 'Favorites', items: favoriteItems })
  }
  const sidebarSections = withSectionActions(
    dynamicNavigation
      ? renderSections
      : renderSections.filter((section, index) => index === 0 || isChatSection(section)),
    chatSectionActions(teamId, onSelect),
  )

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
  const selectFlat = useStableCallback((key: string) => {
    if (teamView && key.startsWith('agent-session:')) {
      if (orderedBots.some((item) => item.key === key)) setSidebarMode(teamId, 0)
      else setSidebarMode(teamId, 1)
    }
    projects.select(key)
    closeDrawer()
  })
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

  const createTask = () => {
    setSidebarMode(teamId, 1)
    if (mode === 'code') newCodeDraft(teamId, paneId, state.filter)
    else setWorkMode(teamId, paneId, { flow: null, page: undefined })
    selectFlat('team.agent')
  }
  const flatSections: Section[] = [
    {
      items: [
        { key: 'team.home', label: t('Home'), icon: House, enabled: true },
        { key: 'team.inbox', label: t('Inbox'), icon: Inbox, enabled: true, badge: inboxCount },
        { key: 'team.board', label: t('Board'), icon: Columns3, enabled: true },
        { key: 'team.agent-skills', label: t('Library'), icon: Library, enabled: true },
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
    { items: [{ key: 'team.archived-chats', label: t('Archived'), icon: Archive, enabled: true }] },
  ]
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
  return {
    paneId,
    mode,
    codeItems,
    openMode,
    sidebarSections,
    createTask,
    flatSections,
    selectFlat,
    searchCode,
    listProps,
    showSidebar,
    closeDrawer,
  }
}

export function useSidebarNavigation(props: SidebarProps) {
  const items = useSidebarItems(props)
  const modes = useSidebarModes(items)

  return { ...items, ...modes }
}
