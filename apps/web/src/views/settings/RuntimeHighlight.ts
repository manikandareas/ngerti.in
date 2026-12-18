import { createContext, useContext } from 'react'

export const RuntimeHighlight = createContext<{
  highlight: string | null
  setHighlight: (id: string | null) => void
} | null>(null)

export function useRuntimeHighlight(id: string) {
  const context = useContext(RuntimeHighlight)
  return {
    'data-highlighted': context?.highlight === id || undefined,
    onPointerEnter: () => context?.setHighlight(id),
    onPointerLeave: () => context?.setHighlight(null),
    onFocus: () => context?.setHighlight(id),
    onBlur: () => context?.setHighlight(null),
  }
}
