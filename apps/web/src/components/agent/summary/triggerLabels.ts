import { t } from '../../../i18n'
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
  if (trigger.nextRunAt)
    return t('Next: {time}', { time: new Date(trigger.nextRunAt).toLocaleString() })
  if (trigger.triggerType === 'webhook') return t('Waiting for webhook')

  return t('No upcoming runs')
}
