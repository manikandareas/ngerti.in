import { useLayoutEffect, useState } from 'react'

import type { RefObject } from 'react'

// Keep the last panel layout until its CSS transitions finish, including a reversed entry.
export function usePanelExit<T extends string>(ref: RefObject<HTMLElement | null>, mode: T | null) {
  const [last, setLast] = useState(mode)

  if (mode && mode !== last) setLast(mode)

  useLayoutEffect(() => {
    if (mode || !last) return
    const transitions = ref.current?.getAnimations() ?? []
    if (!transitions.length) {
      setLast(null)
      return
    }
    let cancelled = false
    void Promise.allSettled(transitions.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setLast(null)
    })

    return () => {
      cancelled = true
    }
  }, [mode, last, ref])

  return mode ?? last
}
