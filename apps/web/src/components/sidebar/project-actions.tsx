import { opensRowMenu } from './row-menu'
import type { ReactNode } from 'react'

import { iconButton } from './projectActionStyles.ts'
import { ProjectPicker } from './ProjectPicker'

export function RowButton({
  label,
  onPress,
  children,
}: {
  label: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    // A span, not a button: it can sit inside a sidebar row, which is a button itself.
    <span
      role="button"
      tabIndex={0}
      aria-label={label}
      title={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onPress()
      }}
      onKeyDown={(event) => {
        if (!opensRowMenu(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        onPress()
      }}
      className={iconButton}
    >
      {children}
    </span>
  )
}

/** Beside Tasks: open a folder on this computer, or clone a repository into one. */
export function AddProjectButton({ teamId }: { teamId: string }) {
  return <ProjectPicker key={teamId} teamId={teamId} />
}

export { ProjectSettingsButton } from './ProjectSettingsButton'
