import { useLayoutEffect, useRef } from 'react'

import type { WorkMode } from './code/workMode'
import type { ReactNode } from 'react'

/** Animate only the incoming view, without mounting a second set of live controls. */
export function ModeSlide({
  mode,
  page,
  children,
}: {
  mode: WorkMode | undefined
  page?: string
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef({ mode, page })

  useLayoutEffect(() => {
    if (!mode) return
    const from = previous.current

    previous.current = { mode, page }
    if (!from.mode || !root.current || (from.mode === mode && from.page === page)) return
    root.current.dataset.enterScreen = from.mode === mode ? 'page' : mode
  }, [mode, page])

  return (
    <div
      ref={root}
      className="workspace-mode flex min-h-0 min-w-0 flex-1 flex-col"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) delete event.currentTarget.dataset.enterScreen
      }}
    >
      {children}
    </div>
  )
}
