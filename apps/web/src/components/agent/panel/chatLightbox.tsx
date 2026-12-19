import { useCallback, useMemo, useState } from 'react'

import { ChatLightboxContext } from './chatLightboxContext'
import { ImageLightbox } from './messageInline'

import type { OpenLightboxRequest } from './chatLightboxContext'
import type { ReactNode } from 'react'

/**
 * Single lightbox dialog host per mounted chat so media rows never mount
 * redundant closed Dialog roots while scrolling.
 */
export function ChatLightboxProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<OpenLightboxRequest | null>(null)
  const open = useCallback((request: OpenLightboxRequest) => setState(request), [])
  const api = useMemo(() => ({ open }), [open])

  return (
    <ChatLightboxContext.Provider value={api}>
      {children}
      {state && (
        <ImageLightbox
          images={state.images}
          index={state.index}
          onIndexChange={(next) => {
            state.onIndexChange?.(next)
            if (next === null) setState(null)
            else setState((prev) => (prev ? { ...prev, index: next } : null))
          }}
          onDownload={state.onDownload}
        />
      )}
    </ChatLightboxContext.Provider>
  )
}
