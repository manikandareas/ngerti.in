import { nextCronRuns, spreadWithinMinute } from '@/lib/cron'

import { getConversationBySessionId } from '../db'
import { readsConversation } from '../db/access'
import { assertTeamMember, assertTriggerAccess, canManageTrigger } from '../trigger-access'
import { agentTriggers } from '../trigger-db'

import { triggerListFilter } from './list-filter'
import { triggerScheduleDescription } from './schedule-description'
import { findManagedTrigger, parseTriggerId, serializeTrigger } from './shared'

import type { TriggerActor } from '../trigger-access'
import type { SerializedTrigger } from './shared'

export async function listTriggers(
  scope: {
    userId: string
    teamId?: string
  },
  targetSessionId?: string,
) {
  if (scope.teamId) await assertTeamMember(scope)
  if (scope.teamId && targetSessionId) {
    const conversation = await getConversationBySessionId(targetSessionId)

    if (conversation?.teamId !== scope.teamId || !readsConversation(conversation, scope.userId)) {
      return []
    }
  }
  const rows = await agentTriggers()
    .find(triggerListFilter(scope, targetSessionId))
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray()

  return rows.map((trigger) => {
    const owns = canManageTrigger(trigger, scope.userId)
    const serialized = serializeTrigger(trigger, false, owns)

    let nextRunAt = serialized.nextRunAt?.toISOString() ?? null

    if (trigger.enabled && trigger.onceAt) nextRunAt = trigger.onceAt.toISOString()
    else if (trigger.enabled && trigger.triggerType === 'cron' && trigger.cronExpression) {
      // Use the same second as the scheduler at the end of the usage period.
      const expression = spreadWithinMinute(trigger._id.toHexString(), trigger.cronExpression)

      nextRunAt = nextCronRuns(expression, 1, trigger.timeZone)[0] ?? null
    }

    return {
      ...serialized,
      scheduleDescription: triggerScheduleDescription(trigger),
      canManage: owns,
      canDelete: owns,
      nextRunAt,
    }
  })
}

/** The single-trigger view exposes the webhook secret only to an authorized manager. */
export async function getTrigger(
  triggerId: string,
  actor: TriggerActor,
): Promise<SerializedTrigger & { canManage: boolean }> {
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'read')
  const exposeSecret = canManageTrigger(trigger, typeof actor === 'string' ? actor : actor.userId)

  return {
    ...serializeTrigger(trigger, exposeSecret, exposeSecret),
    // As in the list, so a card shows its switch only to whoever may flip it.
    canManage: exposeSecret,
  }
}

export { expireTriggers } from '../trigger-scheduler'
