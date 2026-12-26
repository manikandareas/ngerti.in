import { useId, useState } from 'react'

import { operationLive } from '../../../api/cloud-operation'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Detail } from '../CloudNotice'

import { say } from './copy'
import { exitError, useExitRequest } from './useExit'

import type { CloudSummary } from '../../../api/cloud'

export type DeletionTarget = { computerId: string; generation: number }

const WORD = 'DELETE'

function Impact({ summary, id }: { summary: CloudSummary; id: string }) {
  const busy = Boolean(summary.activeRun) || summary.operations?.some(operationLive)

  return (
    <>
      <p id={id} className="font-medium text-main">
        {say('lost')}
      </p>
      <p>{say('exportFirst')}</p>
      <p className={busy ? 'font-medium text-main' : undefined}>{say(busy ? 'busy' : 'stops')}</p>
      <p>{say('kept')}</p>
      {summary.routines.some((routine) => routine.enabled) && <p>{say('routines')}</p>}
    </>
  )
}

export function DeleteDialog({
  teamId,
  team,
  target,
  changed,
  summary,
  close,
  onDone,
}: {
  teamId: string
  team: string
  /** The Computer as it was when the dialog opened. */
  target: DeletionTarget
  changed: boolean
  summary: CloudSummary
  close: () => void
  onDone: () => void
}) {
  const [typed, setTyped] = useState('')
  const field = useId()
  const { mutate, isPending, error } = useExitRequest(teamId, 'deletions')
  const blocked = isPending || changed || typed.trim() !== WORD

  return (
    <Modal
      open
      onClose={() => {
        if (!isPending) close()
      }}
      width={448}
      closeOnBackdrop={false}
      focusFirstControl={false}
      title={say('deleteTitle')}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button variant="ghost" disabled={isPending} onClick={close}>
            {say('cancel')}
          </Button>
          <Button
            variant="destructive"
            focusableWhenDisabled={isPending}
            disabled={blocked}
            onClick={() =>
              mutate({ resource: 'computer', ...target, confirmation: WORD }, { onSuccess: onDone })
            }
          >
            {isPending ? say('deleting') : say('delete')}
          </Button>
        </div>
      }
    >
      <div className="space-y-2 px-4 py-3 text-[13px] leading-5 text-secondary sm:space-y-4 sm:px-5 sm:py-4">
        <Impact summary={summary} id={`${field}-impact`} />
        <dl className="rounded-xl bg-surface-sunken px-3 py-2">
          <Detail label={say('workspace')}>{team}</Detail>
          <Detail label={say('generation')}>{target.generation}</Detail>
        </dl>
        <div className="space-y-1.5">
          <label htmlFor={field} className="block font-medium text-main">
            {say('confirm')}
          </label>
          <Input
            id={field}
            aria-describedby={`${field}-impact`}
            className="w-full scroll-my-3"
            onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest' })}
            value={typed}
            disabled={isPending}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        {changed && !isPending && <p role="alert">{say('changed')}</p>}
        {error && !changed && <p role="alert">{exitError(error)}</p>}
      </div>
    </Modal>
  )
}
