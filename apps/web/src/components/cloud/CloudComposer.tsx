import { t } from '../../i18n'
import { openCloudPlan } from '../../views/onboarding/setup/agentSetupStore'

import { CloudNotice } from './CloudNotice'
import { credits, duration, meter, sendStartsComputer } from './format'

import type { CloudSummary } from '../../api/cloud'

const link = 'font-medium text-main underline-offset-2 hover:underline'

/** Whole minutes left by the server's clock, as of the last refresh. */
function minutesLeft(summary: CloudSummary) {
  if (!summary.activeRun) return 0

  return Math.ceil((Date.parse(summary.activeRun.cutoff) - Date.parse(summary.asOf)) / 60_000)
}

function RunLimit({ summary }: { summary: CloudSummary }) {
  const minutes = minutesLeft(summary)

  if (minutes <= 0 || minutes > 5) return null

  return (
    <p role="status">
      {minutes === 1
        ? t('This run has 1 minute left. Save your work before it stops.')
        : t('This run has {n} minutes left. Save your work before it stops.', { n: minutes })}
    </p>
  )
}

function ModelPayer({
  managed,
  teamPays,
  summary,
}: {
  managed: boolean
  teamPays: boolean
  summary?: CloudSummary
}) {
  if (!managed)
    return (
      <span>
        {teamPays
          ? t('Your team account pays for the model.')
          : t('Your AI account pays for the model.')}
      </span>
    )
  const ai = summary && meter(summary, 'ai_nano_usd')

  return (
    <>
      <span className="inline-flex items-center gap-1.5 font-medium text-main">
        <img src="/favicon.svg" alt="" className="size-4 rounded" />
        Ngertiin AI
      </span>
      {summary && (
        <span className="break-words">{t('Paid by {team}', { team: summary.teamName })}</span>
      )}
      {ai && <span>{t('{n} credits', { n: credits(ai.available) })}</span>}
    </>
  )
}

function PlanLinks({
  managed,
  summary,
  review,
}: {
  managed: boolean
  summary: CloudSummary
  review: () => void
}) {
  const { offer } = summary

  return (
    <>
      <button type="button" className={link} onClick={openCloudPlan}>
        {t('View limits')}
      </button>
      {managed && offer && (
        <button type="button" className={link} onClick={review}>
          {offer.accepted ? t('Manage consent') : t('Review processing')}
        </button>
      )}
    </>
  )
}

function SendStatus({
  issue,
  retry,
  showIdle,
  starts,
}: {
  issue?: string
  retry?: () => void
  showIdle: boolean
  starts: boolean
}) {
  if (issue)
    return (
      <p role="status">
        {issue}{' '}
        {retry && (
          <button type="button" onClick={retry} className="font-medium text-main underline">
            {t('Retry')}
          </button>
        )}
      </p>
    )
  if (starts)
    return (
      <p>
        {t(
          'Sending starts your private Computer. It uses Computer time while awake and pauses after 15 idle minutes.',
        )}
      </p>
    )
  if (!showIdle) return null

  return <p>{t('Computer time includes idle time while awake. Paused time is free.')}</p>
}

function startsComputer(summary?: CloudSummary) {
  if (!summary || summary.computer?.state === 'provisioning') return false

  return sendStartsComputer(summary)
}

function ComputerTime({ summary }: { summary: CloudSummary }) {
  const time = meter(summary, 'computer_seconds')

  if (!time) return null

  return (
    <span>
      ·{' '}
      {time.held > 0 ? (
        t('{time} of Computer time on hold', { time: duration(time.held) })
      ) : (
        <>
          {duration(time.available)} {t('Private Computer')}
        </>
      )}
    </span>
  )
}

/** Who pays for the next message, what is left, and why it may not be sent. */
export function CloudComposer({
  teamId,
  summary,
  managed,
  teamPays,
  issue,
  showIdle,
  running,
  retry,
  onChangeAccount,
  dialog,
  review,
  close,
  onAccepted,
}: {
  teamId?: string
  summary?: CloudSummary
  managed: boolean
  teamPays: boolean
  issue?: string
  showIdle: boolean
  running: boolean
  retry?: () => void
  onChangeAccount?: () => void
  dialog?: 'review' | 'send'
  review: () => void
  close: () => void
  onAccepted: () => void
}) {
  const offer = summary?.offer

  return (
    <div className="mb-2 space-y-1 text-xs leading-[18px] text-secondary">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <ModelPayer managed={managed} teamPays={teamPays} summary={summary} />
        {summary && <ComputerTime summary={summary} />}
        {summary && <PlanLinks managed={managed} summary={summary} review={review} />}
        {onChangeAccount && (
          <button
            type="button"
            className="font-medium text-main hover:underline"
            onClick={onChangeAccount}
          >
            {t('Change account')}
          </button>
        )}
      </div>
      <SendStatus
        issue={issue}
        retry={retry}
        showIdle={showIdle}
        starts={managed && startsComputer(summary)}
      />
      {running && summary && <RunLimit summary={summary} />}
      {dialog && summary && offer && teamId && (
        <CloudNotice
          key={dialog}
          teamId={teamId}
          summary={summary}
          teamName={summary.teamName}
          close={close}
          onAccepted={dialog === 'send' ? onAccepted : undefined}
        />
      )}
    </div>
  )
}
