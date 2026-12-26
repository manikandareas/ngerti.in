import { useRef, useState } from 'react'

import { deletionPending } from '../../../api/cloud-operation'
import { Button } from '../../ui/button'

import { say } from './copy'
import { DeleteDialog } from './DeleteDialog'
import { ExportDialog } from './ExportDialog'

import type { DeletionTarget } from './DeleteDialog'
import type { CloudSummary } from '../../../api/cloud'

function changed(summary: CloudSummary, target: DeletionTarget) {
  const { computer } = summary

  return (
    deletionPending(summary) ||
    computer?.id !== target.computerId ||
    computer.generation !== target.generation
  )
}

export function CloudExit({
  teamId,
  summary,
  team,
}: {
  teamId: string
  summary: CloudSummary
  team: string
}) {
  const [exporting, setExporting] = useState<DeletionTarget | 'chats'>()
  const [target, setTarget] = useState<DeletionTarget>()
  const section = useRef<HTMLElement>(null)
  const { computer } = summary
  const pending = deletionPending(summary)

  return (
    <section
      ref={section}
      aria-label={say('title')}
      tabIndex={-1}
      className="space-y-4 border-t border-line-control/60 pt-4 text-[13px] leading-5 outline-none"
    >
      <h2 className="font-medium">{say('title')}</h2>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-[230px] text-secondary">{say('exportAbout')}</p>
        <Button variant="secondary" size="sm" onClick={() => setExporting('chats')}>
          {say('export')}
        </Button>
      </div>
      {computer?.id && !pending && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-[230px] text-secondary">
            {say(computer.state === 'ready' ? 'diskAbout' : 'diskInactive')}
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={computer.state !== 'ready'}
            onClick={() =>
              setExporting({ computerId: computer.id ?? '', generation: computer.generation })
            }
          >
            {say('diskExport')}
          </Button>
        </div>
      )}
      {pending && <p role="status">{say('pending')}</p>}
      {computer?.id && !pending && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-[230px] text-secondary">{say('deleteAbout')}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setTarget({ computerId: computer.id ?? '', generation: computer.generation })
            }
          >
            {say('delete')}
          </Button>
        </div>
      )}
      {exporting && (
        <ExportDialog
          teamId={teamId}
          target={exporting === 'chats' ? undefined : exporting}
          changed={
            exporting !== 'chats' && (changed(summary, exporting) || computer?.state !== 'ready')
          }
          close={() => setExporting(undefined)}
        />
      )}
      {target && (
        <DeleteDialog
          teamId={teamId}
          team={team}
          target={target}
          changed={changed(summary, target)}
          summary={summary}
          close={() => setTarget(undefined)}
          onDone={() => {
            setTarget(undefined)
            // The button that opened this is gone by now; keep the keyboard's place.
            section.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </section>
  )
}
