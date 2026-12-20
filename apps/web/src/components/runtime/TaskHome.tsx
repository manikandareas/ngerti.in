import { TaskIsland } from './TaskIsland'
import { TaskStarters } from './TaskStarters'

import type { ReactNode } from 'react'

export type TaskHomeProps = { title: string; projectControl?: ReactNode; shown?: boolean }

export function TaskHome({
  title,
  projectControl,
  shown = true,
  ready,
  showStarters,
  onPick,
  children,
}: TaskHomeProps & {
  ready: boolean
  showStarters: boolean
  onPick: (text: string) => void
  children: ReactNode
}) {
  return (
    <div className="@container">
      <div className="text-center">
        {shown && <TaskIsland ready={ready} />}
        <h1 className="mt-3 text-balance break-words text-[22px] font-semibold leading-tight tracking-tight text-main @[460px]:text-[27px]">
          {title}
        </h1>
      </div>
      {projectControl}
      {children}
      <div className="mt-4 min-h-10">
        {!ready && showStarters && <TaskStarters onPick={onPick} />}
      </div>
    </div>
  )
}
