import { useLayoutEffect, useRef } from 'react'

import type { WorkMode } from './code/workMode'
import type { ReactNode } from 'react'

/** Animate only the incoming view, without mounting a second set of live controls. */
export function ModeSlide({
  mode,
  children,
}: {
  mode: WorkMode | undefined
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef(mode)

  useLayoutEffect(() => {
    if (!mode || previous.current === mode) return
    if (previous.current && root.current) root.current.dataset.enterMode = mode
    previous.current = mode
  }, [mode])

  return (
    <div
      ref={root}
      className="workspace-mode flex min-h-0 min-w-0 flex-1 flex-col"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) delete event.currentTarget.dataset.enterMode
      }}
    >
      {children}
    </div>
  )
}
