import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { DraftProjectMenu } from '../../code/CodeProjectPicker'

import { BypassControlMenu } from './composerMenus'
import { ProjectCheckoutControl } from './ProjectCheckoutControl'

import type { ComposerProps } from './composerProps'
import type { ReactNode } from 'react'

/** The strip under a Code composer: its project and checkout, permissions and account. */
export function ComposerCodeContext({
  teamId,
  newChat,
  readOnly,
  hero,
  bypassControl,
  runtimePicker,
  connectionTools,
}: {
  teamId?: string
  newChat?: boolean
  readOnly: boolean
  hero: boolean
  bypassControl: ComposerProps['bypassControl']
  runtimePicker: ReactNode
  connectionTools: ReactNode
}) {
  const code = useCodeHost()

  if (!code) return null
  const { registerContextBar } = code

  return (
    <div
      className="@container mt-1.5 flex min-w-0 items-center gap-0.5 text-[13px] text-secondary"
      data-code-context
    >
      {newChat && code.draft && teamId && (
        <>
          <DraftProjectMenu host={code} teamId={teamId} device />
          {code.project && <ProjectCheckoutControl teamId={teamId} project={code.project} />}
        </>
      )}
      {!newChat && code.workspace && <div className="contents" ref={registerContextBar} />}
      {readOnly && runtimePicker}
      {bypassControl && !readOnly && (
        <BypassControlMenu bypassControl={bypassControl} hero={hero} toolbar />
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1">{connectionTools}</div>
    </div>
  )
}
