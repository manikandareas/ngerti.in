import { watchStamp } from '../../app/workspace/code/codeNotices'

import type { Item } from './types'
import type { AgentConversation } from '../../api'

export function codeShelf(item: Item, now: number, task?: AgentConversation, childWorking = false) {
  const org = item.projectOrganization

  if (org?.pinned) return 'Pinned'
  if (
    item.dot === 'waiting' ||
    (task &&
      (watchStamp(task) ||
        task.projectRecoveryId ||
        task.workspace?.state === 'failed' ||
        task.runtimeState?.state === 'interrupted' ||
        ['failed', 'resume_failed'].includes(task.runtimeState?.phase ?? '') ||
        task.runtimeState?.automation?.error))
  )
    return 'Active'
  const active = Date.parse(item.lastActiveAt ?? '') || 0

  if (
    org?.snoozedUntil &&
    Date.parse(org.snoozedUntil) > now &&
    (!org.snoozedAt || active <= Date.parse(org.snoozedAt))
  )
    return 'Snoozed'
  if (item.taskState === 'working') return 'Working'
  if (org?.settledAt && active <= Date.parse(org.settledAt)) return 'Settled'
  if (
    !item.unread &&
    (childWorking ||
      task?.runtimeState?.automation?.running ||
      task?.runtimeState?.automation?.pending.length ||
      task?.linkedResources?.some(
        (resource) => resource.watch && resource.watch.mode !== 'off' && !resource.watch.paused,
      ))
  )
    return 'Working'

  return 'Active'
}
