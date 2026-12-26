import { useRef, useState } from 'react'

import { useCloudAction } from '../../api/cloud'
import { deletionPending, operationLive } from '../../api/cloud-operation'
import { t } from '../../i18n'
import { Modal } from '../Modal'
import { Scenery } from '../runtime/Scenery'
import { Button } from '../ui/button'

import { Detail } from './CloudNotice'
import { dateTime, duration, meter } from './format'

import type { CloudAction, CloudSummary } from '../../api/cloud'

type Computer = NonNullable<CloudSummary['computer']>
type Kind = 'start' | 'resume' | 'pause'
type Request = { kind: Kind; action: CloudAction; body: Record<string, unknown> }

function computerStatus(state: string) {
  switch (state) {
    case 'provisioning':
      return t('Preparing')
    case 'ready':
    case 'running':
      return t('Running')
    case 'pausing':
      return t('Stopping. Checking the final time.')
    case 'paused':
      return t('Paused')
    case 'unknown':
      return t('Checking the Computer’s status. New work will wait.')
    default:
      return t('Not ready')
  }
}

function statusLabel(summary: CloudSummary) {
  if (deletionPending(summary)) return t('Deletion pending')

  return summary.computer ? computerStatus(summary.computer.state) : t('Not started')
}

function startRequest({ actions, computer, operations, revision }: CloudSummary) {
  const starting = operations?.some((o) => o.source === 'manual' && operationLive(o))

  if (!actions.provision || starting) return
  const body = { source: 'manual', revision }

  if (!computer) return { kind: 'start', action: 'starts', body } satisfies Request
  if (!computer.canResume || !computer.id) return

  return {
    kind: 'resume',
    action: 'starts',
    body: { ...body, allocationId: computer.id, generation: computer.generation },
  } satisfies Request
}

function pauseRequest({ computer }: CloudSummary) {
  if (!computer?.canPause || !computer.id) return

  return {
    kind: 'pause',
    action: `computers/${encodeURIComponent(computer.id)}/pause`,
    body: { generation: computer.generation, confirm: true },
  } satisfies Request
}

const same = (a: Request, b?: Request) => JSON.stringify(a) === JSON.stringify(b)

function StartNotice({ summary, team }: { summary: CloudSummary; team: string }) {
  const time = meter(summary, 'computer_seconds')

  return (
    <>
      <p>
        {t(
          'Computer time starts once your Computer is ready. It counts while awake, even when idle, and pauses after 15 idle minutes.',
        )}
      </p>
      <dl className="rounded-xl bg-surface-sunken px-3 py-2">
        <Detail label={t('Paid by')}>{team}</Detail>
        {time && <Detail label={t('Computer time left')}>{duration(time.available)}</Detail>}
      </dl>
      <p>{t('Starting the Computer uses no AI credits.')}</p>
    </>
  )
}

function PauseImpact({ summary }: { summary: CloudSummary }) {
  const busy = Boolean(summary.activeRun) || summary.operations?.some(operationLive)

  return (
    <>
      {busy && (
        <p className="font-medium text-main">
          {t('Your Computer has active or waiting work. Pausing affects all of it.')}
        </p>
      )}
      <p>
        {t(
          'Work in progress will be interrupted. Check what finished before running it again. Your files stay saved.',
        )}
      </p>
      {summary.routines.some((routine) => routine.enabled) && (
        <p>{t('Routines stay on and can start the Computer again. Pause them separately.')}</p>
      )}
    </>
  )
}

const copyOf = (kind: Kind) =>
  ({
    start: { title: t('Start private Computer?'), confirm: t('Start Computer') },
    resume: { title: t('Resume private Computer?'), confirm: t('Resume Computer') },
    pause: { title: t('Pause private Computer?'), confirm: t('Pause now') },
  })[kind]

function ConfirmComputer({
  request,
  changed,
  summary,
  team,
  mutation,
  close,
  onDone,
}: {
  request: Request
  changed: boolean
  summary: CloudSummary
  team: string
  mutation: ReturnType<typeof useCloudAction>
  close: () => void
  onDone: () => void
}) {
  const { title, confirm } = copyOf(request.kind)
  const { isPending, isError } = mutation

  return (
    <Modal
      open
      onClose={() => {
        if (!isPending) close()
      }}
      width={448}
      headerArtwork={<Scenery scene={request.kind === 'pause' ? 'sleep' : 'computer'} />}
      title={title}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button variant="ghost" disabled={isPending} onClick={close}>
            {t('Cancel')}
          </Button>
          <Button
            focusableWhenDisabled={isPending}
            disabled={isPending || changed}
            onClick={() =>
              mutation.mutate({ action: request.action, body: request.body }, { onSuccess: onDone })
            }
          >
            {isPending ? t('Sending…') : confirm}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 py-4 text-[13px] leading-5 text-secondary">
        {request.kind === 'pause' ? (
          <PauseImpact summary={summary} />
        ) : (
          <StartNotice summary={summary} team={team} />
        )}
        {changed && !isPending && (
          <p role="alert">{t('Your Computer’s status changed. Close and review it again.')}</p>
        )}
        {isError && !changed && (
          <p role="alert">
            {t('Could not confirm this request. Check your connection and try again.')}
          </p>
        )}
      </div>
    </Modal>
  )
}

function ComputerTimes({ computer }: { computer: Computer }) {
  const awake = computer.state === 'ready' || computer.state === 'running'

  return (
    <>
      {awake && computer.idleUntil && (
        <p>{t('Pauses at {date} if idle', { date: dateTime(computer.idleUntil) })}</p>
      )}
      {awake && computer.hardStop && (
        <p className="text-secondary">
          {t('Stops by {date} at the latest', { date: dateTime(computer.hardStop) })}
        </p>
      )}
      {computer.retentionUntil && (
        <p>{t('Files retained until {date}', { date: dateTime(computer.retentionUntil) })}</p>
      )}
    </>
  )
}

export function ComputerControls({
  teamId,
  summary,
  team,
}: {
  teamId: string
  summary: CloudSummary
  team: string
}) {
  const [opened, setOpened] = useState<Request>()
  const section = useRef<HTMLElement>(null)
  // Held here, so closing the dialog and trying again repeats an unanswered request.
  const mutation = useCloudAction(teamId)
  const { computer } = summary
  const deleting = deletionPending(summary)
  const requests = [startRequest(summary), pauseRequest(summary)].filter((r) => r !== undefined)

  if (!computer && !requests.length) return null

  const open = (request: Request) => {
    mutation.reset()
    setOpened(request)
  }

  return (
    <section
      ref={section}
      aria-label={t('Private Computer')}
      tabIndex={-1}
      className="flex flex-wrap items-start justify-between gap-3 border-t border-line-control/60 pt-4 text-[13px] leading-5 outline-none"
    >
      <div className="min-w-0 flex-1 basis-[230px] space-y-1">
        <h2 className="font-medium">{t('Private Computer')}</h2>
        <p role="status">{statusLabel(summary)}</p>
        {computer && !deleting && <ComputerTimes computer={computer} />}
        {!deleting && (
          <p className="text-secondary">{t('No Computer time is used while paused.')}</p>
        )}
      </div>
      {requests.map((request) => (
        <Button
          key={request.kind}
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => open(request)}
        >
          {copyOf(request.kind).confirm}
        </Button>
      ))}
      {opened && (
        <ConfirmComputer
          request={opened}
          changed={!requests.some((request) => same(opened, request))}
          summary={summary}
          team={team}
          mutation={mutation}
          close={() => setOpened(undefined)}
          onDone={() => {
            setOpened(undefined)
            // The button that opened this is gone by now; keep the keyboard's place.
            section.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </section>
  )
}
