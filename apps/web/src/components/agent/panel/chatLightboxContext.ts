import { createContext, useContext } from 'react'

import type { LightboxImage } from './messageInline'

export type OpenLightboxRequest = {
  images: readonly LightboxImage[]
  index: number
  onIndexChange?: (index: number | null) => void
  onDownload?: (index: number) => void
}

export type ChatLightboxApi = {
  open: (request: OpenLightboxRequest) => void
}

export const ChatLightboxContext = createContext<ChatLightboxApi | null>(null)

export function useChatLightbox(): ChatLightboxApi | null {
  return useContext(ChatLightboxContext)
}
