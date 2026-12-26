import { t } from '../../i18n'
import { openCloudPlan } from '../../views/onboarding/setup/agentSetupStore'
import { ChevronDown, ChevronRight, Monitor } from '../code/icons'
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '../ui/popover'

import { CloudNotice } from './CloudNotice'
import { credits, duration, meter, sendStartsComputer } from './format'

import type { CloudMeter, CloudSummary } from '../../api/cloud'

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

function UsageAction({ label, action }: { label: string; action: () => void }) {
  return (
    <PopoverClose
      onClick={action}
      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-surface-hover"
    >
      {label}
      <ChevronRight size={14} className="text-secondary" />
    </PopoverClose>
  )
}

function UsageBalances({ ai, time }: { ai?: CloudMeter; time?: CloudMeter }) {
  if (!ai && !time) return null

  return (
    <div className="space-y-1.5 px-3 pt-1 pb-3 text-secondary">
      <dl className="space-y-1.5">
        {ai && (
          <div className="flex justify-between gap-2">
            <dt>{t('AI credits left')}</dt>
            <dd className="font-medium text-main tabular-nums">{credits(ai.available)}</dd>
          </div>
        )}
        {time && (
          <div className="flex justify-between gap-2">
            <dt>{time.held ? t('Unreserved Computer time') : t('Computer time left')}</dt>
            <dd className="shrink-0 font-medium text-main tabular-nums">
              {duration(time.available)}
            </dd>
          </div>
        )}
      </dl>
      {time && time.held > 0 && (
        <div className="text-xs">
          {t('{time} of Computer time on hold', { time: duration(time.held) })}
        </div>
      )}
    </div>
  )
}

export function CloudUsage({
  managed,
  teamPays,
  summary,
  review,
  onChangeAccount,
}: {
  managed: boolean
  teamPays: boolean
  summary?: CloudSummary
  review: () => void
  onChangeAccount?: () => void
}) {
  const ai = managed && summary ? meter(summary, 'ai_nano_usd') : undefined
  const time = summary && meter(summary, 'computer_seconds')
  const title = managed ? 'Ngertiin AI' : t('Private Computer')
  const payer = teamPays
    ? t('Your team account pays for the model.')
    : t('Your AI account pays for the model.')

  return (
    <Popover>
      <PopoverTrigger
        aria-label={title}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-main data-[popup-open]:bg-surface-hover"
      >
        {managed ? (
          <img src="/favicon.svg" alt="" className="size-4 rounded" />
        ) : (
          <Monitor size={16} />
        )}
        <span className="hidden @[440px]:inline">{title}</span>
        <ChevronDown size={13} />
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72">
        <div className="overflow-y-auto">
          <div className="space-y-1 px-3 py-2">
            <PopoverTitle className="font-medium text-main">{title}</PopoverTitle>
            <PopoverDescription className="text-xs text-secondary [overflow-wrap:anywhere]">
              {managed ? summary && t('Paid by {team}', { team: summary.teamName }) : payer}
            </PopoverDescription>
          </div>
          <UsageBalances ai={ai} time={time} />
          {(summary ?? onChangeAccount) && (
            <div className="border-t border-line-control p-1">
              {summary && <UsageAction label={t('View limits')} action={openCloudPlan} />}
              {managed && summary?.offer && (
                <UsageAction
                  label={summary.offer.accepted ? t('Manage consent') : t('Review processing')}
                  action={review}
                />
              )}
              {onChangeAccount && (
                <UsageAction label={t('Change account')} action={onChangeAccount} />
              )}
            </div>
          )}
          {time && (
            <p className="border-t border-line-control px-3 py-2 text-xs leading-5 text-secondary">
              {t(
                'Computer time starts once your Computer is ready. It counts while awake, even when idle, and pauses after 15 idle minutes.',
              )}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function SendStatus({
  issue,
  retry,
  starts,
}: {
  issue?: string
  retry?: () => void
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
  if (starts) return <p>{t('Sending starts your Computer and uses Computer time.')}</p>

  return null
}

function startsComputer(summary?: CloudSummary) {
  if (!summary || summary.computer?.state === 'provisioning') return false

  return sendStartsComputer(summary)
}

function LowCredits({ summary }: { summary: CloudSummary }) {
  const ai = meter(summary, 'ai_nano_usd')

  if (!ai?.included || ai.spent < ai.included * 0.8) return null

  return (
    <p role="status">
      {t('AI credits left')} · {credits(ai.available)}
    </p>
  )
}

export function CloudComposer({
  teamId,
  summary,
  managed,
  issue,
  running,
  retry,
  dialog,
  review,
  close,
  onAccepted,
}: {
  teamId?: string
  summary?: CloudSummary
  managed: boolean
  issue?: string
  running: boolean
  retry?: () => void
  dialog?: 'review' | 'send'
  review: () => void
  close: () => void
  onAccepted: () => void
}) {
  const offer = managed ? summary?.offer : null

  return (
    <div className="mb-2 space-y-1 text-xs leading-[18px] text-secondary empty:hidden">
      <SendStatus issue={issue} retry={retry} starts={managed && startsComputer(summary)} />
      {!issue && offer?.accepted === false && (
        <button type="button" className={link} onClick={review}>
          {t('Review processing')}
        </button>
      )}
      {!issue && managed && summary && <LowCredits summary={summary} />}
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
