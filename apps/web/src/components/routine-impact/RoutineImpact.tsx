import { skipToken, useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { useProactiveSettings } from '../../api/proactive'
import { locale, t } from '../../i18n'
import { useOpenedConversation } from '../../lib/openedConversation'
import { queryKeys } from '../../lib/query/keys'
import { utcOffsetLabel, viewerTimeZone, zoneLabel } from '../../views/triggers/cronTime'
import { dateTime, duration, number } from '../cloud/format'
import { Button } from '../ui/button'
import { AppSelect } from '../ui/select'

import { say } from './copy'
import { triggerSchedule } from './impact'
import { useRoutineImpact } from './useRoutineImpact'

import type { RoutineImpactModel } from './useRoutineImpact'
import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { AgentConversation } from '../../api/agent-types'

const LENGTHS = [1, 5, 15, 30, 60]

function NextTimes({ impact }: { impact: RoutineImpactModel }) {
  const { schedule, plan, now } = impact

  if (schedule.kind === 'webhook') return null
  if (!plan) return <p>{say('invalid')}</p>
  if (!plan.runs.length) return <p>{say('none')}</p>
  const localZone = schedule.kind === 'repeat' ? schedule.hours?.timeZone : undefined
  const timeZone = schedule.kind === 'cron' ? schedule.timeZone : (localZone ?? viewerTimeZone())
  const baseOffset = utcOffsetLabel(new Date(now), timeZone)
  const showZone = plan.runs.some((run) => utcOffsetLabel(run, timeZone) !== baseOffset)
  const format = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(showZone ? { timeZoneName: 'short' } : {}),
  })

  return (
    <div>
      <p className="text-tertiary">{say('next', { zone: zoneLabel(timeZone, new Date(now)) })}</p>
      <ul className="tabular-nums">
        {plan.runs.map((run) => (
          <li key={run.getTime()}>
            <time dateTime={run.toISOString()}>{format.format(run)}</time>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Total({ impact }: { impact: RoutineImpactModel }) {
  const { schedule, plan, available, end } = impact

  if (!plan) return null
  const time = duration(plan.seconds)

  if (schedule.kind === 'webhook')
    return (
      <p>
        {say('webhook', { time })}{' '}
        {!impact.unlimited &&
          available !== undefined &&
          say('capacity', { n: number(Math.max(0, Math.floor(available / plan.seconds))) })}
      </p>
    )
  if (!end) return null
  const until = dateTime(new Date(end).toISOString())

  return (
    <p>
      {plan.count
        ? say('total', { runs: number(plan.count), time, end: until })
        : say('outside', { end: until })}
    </p>
  )
}

export function RoutineImpact({ impact }: { impact: RoutineImpactModel | undefined }) {
  const title = useId()

  if (!impact) return null
  const { available, end, short, minutes, setMinutes } = impact

  return (
    <section
      aria-labelledby={title}
      className="grid min-w-0 gap-2 rounded-lg bg-surface-sunken p-3 text-xs leading-5 text-secondary"
      // The estimate is not part of the Routine, so it must not count as an edit to its form.
      onChange={(event) => event.stopPropagation()}
    >
      <h4 id={title} className="font-medium text-main">
        {say('title')}
      </h4>
      {impact.payer && <p className="break-words">{say('payer', { payer: impact.payer })}</p>}
      <NextTimes impact={impact} />
      {impact.schedule.kind === 'repeat' && impact.schedule.hours && (
        <p className="text-tertiary">{say('checkIns')}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {say('length')}
        <AppSelect
          size="sm"
          ariaLabel={say('length')}
          value={String(minutes)}
          onValueChange={(value) => setMinutes(Number(value))}
          options={LENGTHS.map((n) => ({ value: String(n), label: say('minutes', { n }) }))}
        />
      </div>
      <Total impact={impact} />
      {available === undefined ? (
        <p>{say('unknown')}</p>
      ) : (
        <p className="font-medium text-main">
          {say('available', { time: impact.unlimited ? t('Unlimited') : duration(available) })}
        </p>
      )}
      {available !== undefined && !end && <p>{say('inactive')}</p>}
      <p role="status" className="text-status-warning empty:hidden">
        {short && say('short')}
      </p>
      <p className="text-tertiary">{say('scope')}</p>
    </section>
  )
}

/** The same estimate for a saved Routine, shown where it can be turned back on. */
export function TriggerImpact({
  teamId,
  trigger,
  runtimeId,
}: {
  teamId?: string
  trigger: AgentTrigger
  runtimeId?: string
}) {
  const { data: owner } = useProactiveSettings(trigger.proactive ? (teamId ?? '') : '')
  const hours = owner && { ...owner.activeHours, timeZone: owner.timeZone }
  const schedule = triggerSchedule(trigger, hours)

  return <RoutineImpact impact={useRoutineImpact(teamId, schedule, runtimeId)} />
}

type ResumeProps = { teamId?: string; trigger: AgentTrigger; runtimeId?: string }

// A transcript card may describe a Routine from another chat. Read the target
// already loaded by the sidebar or panel without polling for every card.
function SavedTarget({
  teamId,
  trigger,
  sessionId,
}: ResumeProps & { teamId: string; sessionId: string }) {
  const opened = useOpenedConversation(sessionId)
  const { data } = useQuery({
    queryKey: queryKeys.agentSessions(teamId),
    queryFn: skipToken,
    select: (rows: AgentConversation[]) => rows.find((row) => row.sessionId === sessionId),
  })
  const target = data ?? opened

  if (!target?.runtimeId || target.kind === 'channel') return null

  return <TriggerImpact teamId={teamId} trigger={trigger} runtimeId={target.runtimeId} />
}

/** Only while it is off: what turning it back on would use. */
export function ResumeImpact({ teamId, trigger, runtimeId }: ResumeProps) {
  if (trigger.enabled || !trigger.canManage || trigger.groupRoutineExecutor) return null
  if (teamId && trigger.targetSessionId && !runtimeId)
    return <SavedTarget teamId={teamId} trigger={trigger} sessionId={trigger.targetSessionId} />

  return <TriggerImpact teamId={teamId} trigger={trigger} runtimeId={runtimeId} />
}

/** Submits the form with `paused` set. Offered beside Save, never chosen for the user. */
export function SavePaused({
  impact,
  disabled,
}: {
  impact: RoutineImpactModel | undefined
  disabled: boolean
}) {
  if (!impact || (!impact.short && impact.available !== undefined)) return null

  return (
    <Button size="sm" type="submit" name="paused" value="1" variant="secondary" disabled={disabled}>
      {say('savePaused')}
    </Button>
  )
}
