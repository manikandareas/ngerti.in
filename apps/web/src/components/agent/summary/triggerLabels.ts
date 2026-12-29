import { locale, t } from '../../../i18n/index.ts'
import { parseCron, scheduleSummary } from '../../../views/triggers/cron.ts'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

/** The latest urgent alerts the user has not yet marked "not urgent", newest first. */
export function urgentTopics(trigger: AgentTrigger) {
  const marked = new Set(trigger.proactive?.notUrgent?.map((item) => item.key))
  const seen = new Set<string>()

  return (trigger.proactive?.topics ?? [])
    .toReversed()
    .filter((topic) => {
      if (topic.priority !== 'urgent' || marked.has(topic.key) || seen.has(topic.key)) return false
      seen.add(topic.key)

      return true
    })
    .slice(0, 3)
}

export function checkStatus(trigger: AgentTrigger) {
  const proactive = trigger.proactive

  if (!proactive || !trigger.canManage || !trigger.enabled) return null
  switch (proactive.checkState) {
    case 'queued':
      return t('Check queued')
    case 'checking':
      return t('Checking…')
    case 'device':
      return t('Waiting for your computer to reconnect. The check will resume automatically.')
    case 'setup':
      return t('Finish setting up this Bot to start the check.')
    case 'recovery':
      return t('The check was interrupted. Retrying automatically.')
    case undefined:
      break
  }
  if (proactive.findings) {
    const count = proactive.findings

    if ((proactive.delivered ?? 0) < count)
      return t('Awaiting delivery · {count}', { count: count - (proactive.delivered ?? 0) })

    return count === 1 ? t('1 update delivered') : t('{count} updates delivered', { count })
  }

  return null
}

export function nextRunLabel(trigger: AgentTrigger): string {
  if (trigger.loopProgress?.reason === 'condition_met') return t('Completed · File verified')
  if (trigger.loopProgress?.reason === 'run_limit') return t('Completed · Run limit reached')
  if (trigger.loopProgress?.reason === 'safety_limit') return t('Paused · Review before resuming')
  // Why Ngertiin paused it, when it did.
  if (!trigger.enabled) return trigger.executionAuthorizationError ?? t('Paused')
  if (trigger.loopInProgress) return t('Checking…')
  if (trigger.nextRunAt) return t('Next: {time}', { time: routineTime(trigger, trigger.nextRunAt) })
  if (trigger.triggerType === 'webhook') return t('Waiting for webhook')

  return t('No upcoming runs')
}

export function routineLabel(trigger: AgentTrigger) {
  if (!trigger.enabled || trigger.loopProgress?.reason) return nextRunLabel(trigger)
  if (trigger.heartbeatOutcome === 'failed') return t('Last check failed')
  if (trigger.triggerType === 'heartbeat') {
    const minutes = (trigger.heartbeatIntervalSeconds ?? 60) / 60

    if (minutes === 60) return t('Every hour')
    if (minutes % 60 === 0) return t('Every {hours} hours', { hours: minutes / 60 })

    return t('Every {minutes} min', { minutes })
  }

  if (trigger.triggerType === 'cron' && trigger.cronExpression) {
    const mode = parseCron(trigger.cronExpression)
    const zone = trigger.timeZone || 'UTC'
    const label = zoneName(zone)

    if (mode.kind === 'custom') return t('Custom schedule · {zone}', { zone: label })
    if (mode.kind === 'every-n-hours') {
      const minute = String(mode.minute).padStart(2, '0')

      if (mode.n === 1)
        return mode.minute === 0
          ? t('Every hour')
          : t('Runs every hour at minute {minute}', { minute })

      return t('Runs every {n} hours at minute {minute}, from {time}', {
        n: mode.n,
        minute,
        time: `00:${minute} ${label}`,
      })
    }
    const time = `${String(mode.hour).padStart(2, '0')}:${String(mode.minute).padStart(2, '0')} ${label}`

    if (mode.days.length === 7) return t('Runs every day at {time}', { time })
    const fmt = new Intl.DateTimeFormat(locale, {
      weekday: mode.days.length === 1 ? 'long' : 'short',
      timeZone: 'UTC',
    })
    const days = mode.days.map((day) => fmt.format(Date.UTC(2023, 0, 1 + day))).join(', ')

    return t('Runs {days} at {time}', { days, time })
  }

  return trigger.scheduleDescription ?? scheduleSummary(trigger)
}

function zoneName(zone: string) {
  switch (zone) {
    case 'Asia/Jakarta':
    case 'Asia/Pontianak':
      return 'WIB'
    case 'Asia/Makassar':
      return 'WITA'
    case 'Asia/Jayapura':
      return 'WIT'
    default:
      return zone
  }
}

/** A cron expression uses wall time in its own zone. The next run is an absolute instant. */
export function routineTime(trigger: AgentTrigger, value: string) {
  const at = new Date(value)

  if (!Number.isFinite(at.getTime())) return t('No upcoming runs')
  const timeZone =
    trigger.timeZone ||
    (trigger.triggerType === 'cron' ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone)
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }

  try {
    return `${at.toLocaleString(locale, { ...options, timeZone })} ${zoneName(timeZone)}`
  } catch {
    return `${at.toLocaleString(locale, { ...options, timeZone: 'UTC' })} UTC`
  }
}
export function routineName(trigger: AgentTrigger) {
  return trigger.proactive && trigger.name === 'Proactive check-ins'
    ? t('Automatic check-ins')
    : trigger.name
}
