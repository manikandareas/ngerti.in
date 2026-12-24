import Coins01Icon from '@hugeicons/core-free-icons/Coins01Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import { Monitor } from 'lucide-react'

import { t } from '../../i18n'
import { Button } from '../ui/button'

import { SupportCode } from './CloudHistory'
import { credits, dateTime, duration, sourceName, units } from './format'

import type { CloudMeter, CloudSummary } from '../../api/cloud'

export function Balance({ value }: { value: CloudMeter }) {
  const ai = value.unit === 'ai_nano_usd'
  const fraction = value.included ? Math.min(1, value.available / value.included) : 0
  const label = ai ? t('AI credits left') : t('Computer time left')
  const format = (n: number) => (ai ? credits(n) : duration(n))
  const used = value.included ? Math.floor((100 * value.spent) / value.included) : 0

  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-line-control bg-surface-raised p-4">
      <h2 className="flex items-center gap-2 text-[13px] font-medium text-secondary">
        {ai ? <HugeiconsIcon icon={Coins01Icon} size={17} /> : <Monitor size={17} />}
        {label}
      </h2>
      <p className="text-[25px] font-semibold leading-8 tracking-tight tabular-nums">
        {format(value.available)}{' '}
        <span className="text-[13px] font-normal tracking-normal text-secondary">
          / {format(value.included)}
        </span>
      </p>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={value.included}
        aria-valuenow={value.available}
        aria-valuetext={units(value.unit, value.available)}
      >
        <div
          className={
            ai ? 'h-full rounded-full bg-accent-primary' : 'h-full rounded-full bg-action-primary'
          }
          style={{ width: `${String(fraction * 100)}%` }}
        />
      </div>
      <p className="text-xs leading-5 text-secondary">
        {t('{used} used · {held} on hold', { used: format(value.spent), held: format(value.held) })}
      </p>
      {value.held > 0 && (
        <p className="text-xs leading-5 text-secondary">
          {t('Balance before holds · {amount}', { amount: units(value.unit, value.posted, true) })}
        </p>
      )}
      {used >= 80 && (
        <p className="text-xs font-medium" role="status" key={value.threshold}>
          {used >= 100
            ? t('Allowance used up')
            : t('{n}% of this allowance has been used.', { n: used })}
        </p>
      )}
    </section>
  )
}

export function StoppedRun({ run }: { run: NonNullable<CloudSummary['stoppedRun']> }) {
  const message = {
    stopping: t('Stopping the last run. Wait for confirmation before trying again.'),
    run_limit_reached: t('This run reached its spending limit. You can send a smaller follow-up.'),
    managed_ai_exhausted: t('The last request needed more credits than were available.'),
    usage_pending: t('The last run stopped. Wait for usage confirmation before trying again.'),
    interrupted: t('The last run was interrupted. Check what finished before trying again.'),
  }[run.reason]

  return (
    <section className="space-y-1 rounded-xl bg-surface-sunken px-3 py-2.5 text-[13px] leading-5">
      <p role="status">{message}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
        <span>
          {sourceName(run.source)} ·{' '}
          {t('Charged so far · {amount}', { amount: units('ai_nano_usd', run.spent, true) })}
        </span>
        {run.ref && <SupportCode value={run.ref} />}
      </div>
    </section>
  )
}

function daysLeft(days: number) {
  if (!days) return t('Expired')
  if (days === 1) return t('1 day left')

  return t('{n} days left', { n: days })
}

function computerStatus(state: string) {
  if (state === 'paused') return t('Paused')
  if (state === 'running' || state === 'ready') return t('Running')

  return t('Not ready')
}

export function PlanPeriod({
  period,
  asOf,
}: {
  period: NonNullable<CloudSummary['period']>
  asOf: string
}) {
  const days = Math.max(0, Math.ceil((Date.parse(period.end) - Date.parse(asOf)) / 86400000))

  return (
    <div className="text-xs leading-5 text-secondary @[520px]:text-right">
      <p className="font-medium text-main">{daysLeft(days)}</p>
      <p>{days ? t('Valid until {date}', { date: dateTime(period.end) }) : dateTime(period.end)}</p>
    </div>
  )
}

export function PlanOffer({
  offer,
  team,
  onReview,
}: {
  offer: NonNullable<CloudSummary['offer']>
  team: string
  onReview: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
      <div className="min-w-0 flex-1 basis-[230px]">
        <p className="font-medium">Ngertiin AI</p>
        <p className="mt-1 break-words text-secondary">
          {t('Paid by {team}', { team })} · {offer.model}
        </p>
        <p className="mt-1 text-secondary">
          {t('Up to {n} credits per run · {minutes} min', {
            n: offer.limits.credits,
            minutes: offer.limits.minutes,
          })}
        </p>
      </div>
      <Button variant="secondary" size="sm" onClick={onReview}>
        {offer.accepted ? t('Manage consent') : t('Review processing')}
      </Button>
    </div>
  )
}

export function PlanComputer({ computer }: { computer: NonNullable<CloudSummary['computer']> }) {
  return (
    <section className="space-y-1 border-t border-line-control/60 pt-4 text-[13px] leading-5">
      <h2 className="font-medium">{t('Private Computer')}</h2>
      {computer.retentionUntil && (
        <p>{t('Files retained until {date}', { date: dateTime(computer.retentionUntil) })}</p>
      )}
      <p className="text-secondary">
        {computerStatus(computer.state)} · {t('No Computer time is used while paused.')}
      </p>
    </section>
  )
}
