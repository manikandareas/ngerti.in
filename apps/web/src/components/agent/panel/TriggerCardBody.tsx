import { useMinuteClock } from '../../../hooks/useMinuteClock'

import { t } from '../../../i18n'
import { nextOccurrencesAfter } from '../../../views/triggers/calendar/occurrences'

import { untilRun } from './triggerCards'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

const RUN_TIME = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export function NextRuns({ trigger }: { trigger: AgentTrigger }) {
  const now = useMinuteClock()
  const runs = nextOccurrencesAfter(trigger.cronExpression ?? '', now, 3, trigger.timeZone)

  if (!trigger.enabled) {
    return (
      <p className="text-[12.5px] text-tertiary">{t('Paused. Turn it on to resume its runs.')}</p>
    )
  }
  if (runs.length === 0) {
    return <p className="text-[12.5px] text-tertiary">{t('No upcoming runs for this schedule.')}</p>
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11.5px] font-medium text-tertiary">{t('Next runs, your time')}</span>
      <ul className="flex flex-col gap-0.5 text-[12.5px]">
        {runs.map((run) => (
          <li key={run.getTime()} className="flex items-baseline gap-1.5">
            <span className="tabular-nums text-main">{RUN_TIME.format(run)}</span>
            <span className="text-tertiary">{untilRun(run, now)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
