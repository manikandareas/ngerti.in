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

export const ConversationSidebarContext = createContext<ConversationSidebar | null>(null)
export const useConversationSidebar = () => useContext(ConversationSidebarContext)
