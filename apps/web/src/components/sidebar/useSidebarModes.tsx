import { useLayoutEffect, useMemo } from 'react'

import {
  newCodeDraft,
  setWorkMode,
  taskMode,
  useWorkTarget,
  workMode,
} from '../../app/workspace/code/workMode'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { useStableCallback } from '../../hooks/useStableCallback'
import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { openBotChannel } from '../channels/botChannel'
import { isBotChat, recentBotChat } from '../channels/botChats'

import { isChatSection, withChatSections, withSectionActions } from './chat-sections'
import { chatSectionActions } from './section-actions'
import { setSidebarMode } from './sidebarModeStore'
import { useChatNavKeys } from './use-chat-nav-keys'
import { useSidebarItems } from './useSidebarItems.ts'

import type { Section, SidebarProps } from './types'

function useSidebarModes(items: ReturnType<typeof useSidebarItems>) {
  const {
    active,
    agentSessionId,
    chatShown,
    onSelect,
    onOpenKey,
    onSearch,
    collapsed,
    onToggleCollapse,
    dynamicNavigation,
    chatNavKeysLive,
    teamId,
    chief,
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
      return onSelect(`agent-session:${chief.dmChannelId}`)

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
          .map((row) => `agent-session:${row.sessionId}`),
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
      if (active.startsWith('team.')) setWorkMode(teamId, paneId, { mode: 'flow' })

      return
    }
    if (agentSessionId) {
      const current = agentSessions.find((row) => row.sessionId === agentSessionId)
      const projectId = current?.workspace?.projectId

      setWorkMode(
        teamId,
        paneId,
        resolved === 'flow'
          ? {
              mode: 'flow',
              flow: agentSessionId,
              ...(current && isBotChat(current, teamId) && { lastBotChat: agentSessionId }),
            }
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
  const orderedBots = (bots?.items ?? [])
    .filter((item) => !item.botNested && (item.channel || item.bot))
    .sort((a, b) => {
      const first = Boolean(favoriteMatch(a))
      const second = Boolean(favoriteMatch(b))

      if (first && second) return botPins.order.indexOf(a.key) - botPins.order.indexOf(b.key)

      return Number(second) - Number(first)
    })
  const selectFlat = useStableCallback((key: string) => {
    if (teamView && key.startsWith('agent-session:')) {
      if (orderedBots.some((item) => item.key === key)) setSidebarMode(teamId, 0)
      else setSidebarMode(teamId, 1)
    }
    projects.select(key)
    closeDrawer()
  })

  function openChats() {
    const last = recentBotChat(agentSessions, teamId, state.lastBotChat ?? state.flow)

    if (last) selectFlat(`agent-session:${last.sessionId}`)
    else selectFlat('team.chats')
  }
  const openMode = (target: 'flow' | 'code') => {
    if (target === 'flow') return openChats()
    if (mode === 'code') return
    const row = agentSessions.find(
      (item) => item.sessionId === state.code && taskMode(item) === 'code',
    )

    if (!row && !state.drafts.some((draft) => draft.id === state.draftId))
      newCodeDraft(teamId, paneId, state.filter)
    else setWorkMode(teamId, paneId, { mode: 'code' })
    if (row) selectFlat(`agent-session:${row.sessionId}`)
    else {
      setSidebarMode(teamId, 1)
      selectFlat('team.agent')
    }
  }

  const createTask = () => {
    setSidebarMode(teamId, 1)
    if (mode === 'code') newCodeDraft(teamId, paneId, state.filter)
    else setWorkMode(teamId, paneId, { flow: null })
    selectFlat('team.agent')
  }
  const flatSections: Section[] = [
    { items: orderedBots, loading: bots?.loading },
    ...(dynamicNavigation && favoriteItems.length
      ? [{ title: 'Favorites', items: favoriteItems }]
      : []),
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
    openChats,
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
