import { createContext, useContext } from 'react'

import type { ChannelAgent } from '../../api'

export type SidebarDetails = {
  owner: string
  sessionId: string
  kind: 'Agent' | 'Group' | 'Task'
  open: boolean
  agents?: ChannelAgent[]
  openDetails: () => void
  closeDetails: () => void
}

export type ConversationSidebar = {
  owner: string | null
  target: HTMLDivElement | null
  visible: boolean
  detailsVisible: boolean
  register: (details: SidebarDetails) => () => void
  toggle: () => void
  selectDetails: () => void
}

export type ConversationSidebarMeta = {
  owner: string | null
}

export const ConversationSidebarContext = createContext<ConversationSidebar | null>(null)
export const useConversationSidebar = () => useContext(ConversationSidebarContext)

/** Stable identity across panel open/close and tab switches; only changes when `owner` changes. */
export const ConversationSidebarMetaContext = createContext<ConversationSidebarMeta | null>(null)
export const useConversationSidebarMeta = () => useContext(ConversationSidebarMetaContext)
