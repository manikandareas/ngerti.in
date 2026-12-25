import { NavBar } from './kit'

import type { ReactNode } from 'react'

export function PageFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-surface-canvas">
      <NavBar title={title} />
      <div className="m-scroll grow overflow-y-auto pb-[calc(var(--m-bottom)+20px)]">
        {children}
      </div>
    </div>
  )
}
