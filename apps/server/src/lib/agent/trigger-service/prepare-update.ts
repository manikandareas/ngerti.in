import { isValidCronExpression, isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { assertTriggerAccess } from '../trigger-access'
import { getConversationBySessionId } from '../db'
import { requireGroupRoutineExecutor } from '../group-routine'
import { isSessionRoutine } from '../trigger-db-types'
import { assertTriggerCreationQuota } from './quota'
import { findManagedTrigger, parseTriggerId, validateMinInterval } from './shared'
import type { TriggerActor } from '../trigger-access'
import type { UpdateTriggerPatch } from './shared'

export async function prepareTriggerUpdate(
  triggerId: string,
  actor: TriggerActor,
  patch: UpdateTriggerPatch,
) {
  const _id = parseTriggerId(triggerId)
  const trigger = await findManagedTrigger(_id)

  if (
    trigger.proactive &&
    (patch.timeZone !== undefined || patch.proactiveActiveHours !== undefined)
  )
    throw new AppError(
      400,
      'owner_schedule_required',
      'Change communication hours in Chief of Staff details.',
    )
  if (
    patch.timeZone !== undefined &&
    (!(trigger.triggerType === 'cron' || trigger.proactive) || !isValidTimeZone(patch.timeZone))
  )
    throw new AppError(
      400,
      'invalid_request',
      'timeZone must be an IANA zone for a cron Trigger or a proactive Routine',
    )
  if (patch.proactiveActiveHours !== undefined)
    throw new AppError(400, 'invalid_request', 'Set communication hours in Chief of Staff details.')
  if (patch.proactiveMail !== undefined && !trigger.proactive)
    throw new AppError(400, 'invalid_request', 'proactiveMail applies only to a proactive Routine')

  await assertTriggerAccess(trigger, actor, 'manage')

  const nextName =
    typeof patch.name === 'string' && patch.name.trim()
      ? patch.name.trim().slice(0, 100)
      : trigger.name
  const nextMessageTemplate =
    typeof patch.messageTemplate === 'string' && patch.messageTemplate.trim()
      ? patch.messageTemplate.trim()
      : trigger.messageTemplate

  if (trigger.projectBinding?.continueAtReset && patch.enabled === true && !trigger.enabled)
    throw new AppError(
      409,
      'usage_reset_cancelled',
      'Review the current usage limit before scheduling another continuation.',
    )
  const nextEnabled = typeof patch.enabled === 'boolean' ? patch.enabled : trigger.enabled
  let groupRoutineExecutor = trigger.groupRoutineExecutor

  if (
    patch.groupRoutineExecutor !== undefined ||
    (groupRoutineExecutor && patch.enabled === true && !trigger.enabled)
  ) {
    if (!groupRoutineExecutor || !trigger.targetSessionId || !isSessionRoutine(trigger.triggerType))
      throw new AppError(
        400,
        'invalid_routine_executor',
        'Only a Group Chat Routine can choose its Bot',
      )
    const group = await getConversationBySessionId(trigger.targetSessionId)

    if (!group || group.userId !== trigger.userId || group.teamId !== trigger.teamId)
      throw new AppError(
        409,
        'routine_executor_unavailable',
        'The Group Chat is no longer available',
      )
    groupRoutineExecutor = await requireGroupRoutineExecutor(
      group,
      patch.groupRoutineExecutor === undefined ? groupRoutineExecutor : patch.groupRoutineExecutor,
    )
  }
  const executorChanged = groupRoutineExecutor !== trigger.groupRoutineExecutor
  const loop = trigger.triggerType === 'loop'
  const loopProgress = trigger.loopProgress

  if (
    loop &&
    nextEnabled &&
    (loopProgress?.reason === 'condition_met' || loopProgress?.reason === 'run_limit')
  )
    throw new AppError(409, 'routine_completed', 'This Loop is complete')

  // A row stored before Triggers needed a Task has nowhere to run; it stays off.
  if (nextEnabled && !trigger.targetSessionId) {
    throw new AppError(
      400,
      'trigger_target_session_required',
      'This Trigger has no Task to run in; create a new one in a Task instead',
    )
  }

  // Turning a Trigger back on takes a quota slot back, the same as creating one.
  if (nextEnabled && !trigger.enabled && !trigger.proactive) {
    await assertTriggerCreationQuota({
      userId: trigger.userId,
      teamId: trigger.teamId,
    })
  }

  if (patch.minIntervalSeconds !== undefined) {
    validateMinInterval(trigger.triggerType, patch.minIntervalSeconds)
  }
  if (
    trigger.onceAt &&
    (patch.cronExpression !== undefined ||
      patch.timeZone !== undefined ||
      (nextEnabled && !trigger.enabled && trigger.onceAt.getTime() <= Date.now()))
  )
    throw new AppError(
      409,
      'project_schedule_elapsed',
      'Create a new one-time schedule for a future date.',
    )
  let nextCronExpression = trigger.cronExpression

  if (trigger.triggerType === 'cron' && typeof patch.cronExpression === 'string') {
    if (!isValidCronExpression(patch.cronExpression)) {
      throw new AppError(400, 'invalid_request', 'Invalid cronExpression')
    }
    nextCronExpression = patch.cronExpression.trim()
  }

  return {
    _id,
    trigger,
    nextName,
    nextMessageTemplate,
    nextEnabled,
    groupRoutineExecutor,
    executorChanged,
    loop,
    loopProgress,
    nextCronExpression,
  }
}
