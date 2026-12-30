import { ArrowLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { useCloud } from '../../api/cloud'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { Button } from '../ui/button'

import { CloudHistory } from './CloudHistory'
import { CloudNotice, RequestAccess } from './CloudNotice'
import { PlanOperations } from './CloudOperation'
import { CloudRoutines } from './CloudRoutines'
import { ComputerControls } from './ComputerControls'
import { CloudExit } from './exit/CloudExit'
import { dateTime, duration, meter, recovery, remaining } from './format'
import { PersonalBilling } from './PersonalBilling'
import { Balance, PlanOffer, PlanPeriod, StoppedRun } from './PlanSections'

import type { CloudSummary } from '../../api/cloud'

function balanceLabel(ai: ReturnType<typeof meter>, time: ReturnType<typeof meter>) {
  if (!ai || !time) return t('Review Cloud access and usage')
  if (ai.unlimited || time.unlimited)
    return [
      `${t('AI credits left')} · ${remaining(ai)}`,
      `${t('Computer time left')} · ${remaining(time)}`,
    ].join(' / ')
  if (time.held) return t('{time} of Computer time on hold', { time: duration(time.held) })

  return t('{credits} credits · {time} left', {
    credits: remaining(ai),
    time: remaining(time),
  })
}

export function CloudPlanRow({ teamId, onOpen }: { teamId: string; onOpen: () => void }) {
  const { data } = useCloud(teamId)
  const ai = data && meter(data, 'ai_nano_usd')
  const time = data && meter(data, 'computer_seconds')

  return (
    <button
      type="button"
      data-settings-row={t('Plan & usage')}
      onClick={onOpen}
      className="flex min-h-[58px] w-full items-center gap-4 py-3 text-left hover:bg-state-hover"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium">{t('Plan & usage')}</span>
        <span className="mt-0.5 block text-xs text-secondary">{balanceLabel(ai, time)}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-secondary" />
    </button>
  )
}

function planStatus(summary: CloudSummary) {
  const issue = recovery(summary)

  if (issue !== undefined) return issue

  return summary.offer?.accepted
    ? t('You’ve allowed Ngertiin AI to process your requests.')
    : t('Review AI processing before your first request.')
}

export function PlanDetails({
  teamId,
  summary,
  teamName,
}: {
  teamId: string
  summary: CloudSummary
  teamName?: string
}) {
  const [review, setReview] = useState(false)
  const team = teamName ?? summary.teamName
  const { period, offer } = summary

  return (
    <div className="@container space-y-6 text-main">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[220px]">
          <h2 className="break-words text-[15px] font-medium">{team}</h2>
          <p className="mt-1 text-[13px] leading-5 text-secondary">{planStatus(summary)}</p>
        </div>
        {period && (
          <PlanPeriod period={period} asOf={summary.asOf} trial={summary.trial === 'granted'} />
        )}
      </div>
      {summary.actions.requestAccess && <RequestAccess teamId={teamId} summary={summary} />}
      {summary.meters.length > 0 && (
        <div className="grid gap-3 @[530px]:grid-cols-2">
          {[...summary.meters]
            .sort((a, b) => a.unit.localeCompare(b.unit))
            .map((m) => (
              <Balance key={m.unit} value={m} />
            ))}
        </div>
      )}
      {summary.stoppedRun && summary.stoppedRun.reason !== 'stopping' && (
        <StoppedRun run={summary.stoppedRun} />
      )}
      {summary.pendingSince && (
        <p className="rounded-xl bg-surface-sunken px-3 py-2.5 text-[13px] leading-5">
          {t('Usage pending since {date}. Unconfirmed amounts are held for up to 24 hours.', {
            date: dateTime(summary.pendingSince),
          })}
        </p>
      )}
      {offer && <PlanOffer offer={offer} team={team} onReview={() => setReview(true)} />}
      <ComputerControls teamId={teamId} summary={summary} team={team} />
      <PlanOperations teamId={teamId} summary={summary} />
      <CloudRoutines teamId={teamId} summary={summary} />
      <CloudHistory key={period?.id} teamId={teamId} summary={summary} team={team} />
      <CloudExit teamId={teamId} summary={summary} team={team} />
      <p className="text-xs text-secondary">
        {t('Last updated {date}', { date: dateTime(summary.asOf) })}
      </p>
      {review && offer && (
        <CloudNotice
          summary={summary}
          teamId={teamId}
          teamName={team}
          close={() => setReview(false)}
        />
      )}
    </div>
  )
}

export function CloudPlan({
  teamId,
  teamName,
  onBack,
}: {
  teamId: string
  teamName: string
  onBack: () => void
}) {
  const query = useCloud(teamId)
  const user = useCurrentUser()

  return (
    <div className="@container flex-1 overflow-y-auto scrollbar-thin">
      <div className="mx-auto w-full max-w-[706px] space-y-6 px-4 pb-12 pt-6 @[490px]:px-8 @[490px]:pt-8">
        <Button size="sm" className="-ml-2 text-secondary" variant="ghost" onClick={onBack}>
          <ArrowLeft size={14} />
          {t('Computers')}
        </Button>
        <header className="flex items-center justify-between gap-2">
          <h1 className="text-[22px] font-semibold tracking-tight">{t('Plan & usage')}</h1>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Refresh')}
            disabled={query.isFetching}
            onClick={() => void query.refreshPlan()}
          >
            <RefreshCw size={15} />
          </Button>
        </header>
        {query.isLoading && (
          <p role="status" className="text-sm text-secondary">
            {t('Loading…')}
          </p>
        )}
        {query.isError && (
          <p role="status" className="text-sm text-secondary">
            {t('Couldn’t refresh usage. Check your connection and try again.')}
          </p>
        )}
        {query.data && user && (
          <PersonalBilling key={teamId + user.id} teamId={teamId} userId={user.id} />
        )}
        {query.data && <PlanDetails teamId={teamId} summary={query.data} teamName={teamName} />}
      </div>
    </div>
  )
}
