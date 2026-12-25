import { isDeepStrictEqual } from 'node:util'
import { CRON_TIME_ZONE } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { approveCloudCheck } from '../proactive-setup'
import { cancelRoutineRun } from '../routine-heartbeat'
import { agentTriggers, triggerConfigRevisionFilter } from '../trigger-db'
import { isSessionRoutine } from '../trigger-db-types'
import { changedBy, writeTrigger } from '../trigger-history'
import { scheduleCronTrigger, unscheduleCronTrigger } from '../trigger-scheduler'
import { routinePlacement } from '../routine-placement'
import {
  assertBindableSession,
  serializeTrigger,
  validateHeartbeatInterval,
  validateLoopSchedule,
} from './shared'
import { rollbackTriggerUpdate } from './update-rollback'
import type { TriggerActor } from '../trigger-access'
import type { AgentTrigger } from '../trigger-db'
import type { SerializedTrigger, UpdateTriggerPatch } from './shared'
import type { UpdateFilter } from 'mongodb'

import { prepareTriggerUpdate } from './prepare-update'

/**
 * Patch name / messageTemplate / enabled / cronExpression. The MongoDB write
 * owns the revision fence; scheduler side effects run only after it succeeds
 * and the row is rolled back if reconciliation fails.
 */
export async function updateTrigger(
  triggerId: string,
  actor: TriggerActor,
  patch: UpdateTriggerPatch,
): Promise<SerializedTrigger> {
  const plan = await prepareTriggerUpdate(triggerId, actor, patch)
  const {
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
  } = plan

  const nameChanged = nextName !== trigger.name
  const messageTemplateChanged = nextMessageTemplate !== trigger.messageTemplate
  const cronChanged = nextCronExpression !== trigger.cronExpression
  const nextTimeZone = patch.timeZone ?? trigger.timeZone ?? CRON_TIME_ZONE
  const timeZoneChanged = nextTimeZone !== (trigger.timeZone ?? CRON_TIME_ZONE)
  const minIntervalChanged =
    patch.minIntervalSeconds !== undefined &&
    patch.minIntervalSeconds !== trigger.minIntervalSeconds
  const enabledChanged = nextEnabled !== trigger.enabled
  const heartbeatInterval =
    patch.heartbeatIntervalSeconds === undefined
      ? trigger.heartbeatIntervalSeconds
      : validateHeartbeatInterval(trigger.triggerType, patch.heartbeatIntervalSeconds)
  const heartbeatChanged = heartbeatInterval !== trigger.heartbeatIntervalSeconds
  const loopSchedule =
    patch.loopSchedule === undefined
      ? trigger.loopSchedule
      : validateLoopSchedule(trigger.triggerType, patch.loopSchedule)
  const loopChanged = !isDeepStrictEqual(loopSchedule, trigger.loopSchedule)
  const mail = patch.proactiveMail ?? trigger.proactive?.mail !== false
  const mailChanged = mail !== (trigger.proactive?.mail !== false)
  const substantiveChanged =
    mailChanged ||
    messageTemplateChanged ||
    cronChanged ||
    timeZoneChanged ||
    minIntervalChanged ||
    heartbeatChanged ||
    loopChanged ||
    executorChanged

  if (!nameChanged && !enabledChanged && !substantiveChanged) {
    return serializeTrigger(trigger)
  }

  const $set: Partial<AgentTrigger> & { updatedAt: Date; 'proactive.cloudApproval'?: string } = {
    updatedAt: new Date(),
    ...(nameChanged ? { name: nextName } : {}),
    ...(messageTemplateChanged ? { messageTemplate: nextMessageTemplate } : {}),
    ...(executorChanged ? { groupRoutineExecutor } : {}),
    ...(enabledChanged ? { enabled: nextEnabled } : {}),
    ...(cronChanged && nextCronExpression ? { cronExpression: nextCronExpression } : {}),
    ...(timeZoneChanged ? { timeZone: nextTimeZone } : {}),
    ...(minIntervalChanged ? { minIntervalSeconds: patch.minIntervalSeconds } : {}),
    ...(trigger.triggerType === 'heartbeat' &&
    heartbeatInterval &&
    (heartbeatChanged || enabledChanged)
      ? {
          heartbeatIntervalSeconds: heartbeatInterval,
          heartbeatNextAt: new Date(Date.now() + heartbeatInterval * 1000),
        }
      : {}),
  }

  if (
    !trigger.projectBinding &&
    trigger.targetSessionId &&
    (executorChanged || (enabledChanged && nextEnabled))
  ) {
    const task = await assertBindableSession(
      trigger.targetSessionId,
      trigger.teamId,
      trigger.userId,
    )
    const revision = await routinePlacement(task, groupRoutineExecutor)

    if (trigger.proactive && enabledChanged && nextEnabled)
      Object.assign($set, await approveCloudCheck(actor, trigger, revision, heartbeatInterval))
    if (revision) $set.placementRevision = revision
    else if (trigger.placementRevision)
      throw new AppError(
        409,
        'routine_binding_changed',
        'Reconnect the Task before enabling this Routine.',
      )
  }
  if (mailChanged) ($set as Record<string, unknown>)['proactive.mail'] = mail
  if (loop && loopSchedule) {
    const now = $set.updatedAt

    if (loopChanged) $set.loopSchedule = loopSchedule
    if (trigger.heartbeatRun) {
      $set.heartbeatNextAt = new Date(
        now.getTime() +
          (loopChanged
            ? loopSchedule.intervalSeconds
            : (trigger.loopPacing?.delaySeconds ?? loopSchedule.intervalSeconds)) *
            1000,
      )
    } else if (loopChanged || !trigger.heartbeatNextAt) {
      $set.heartbeatNextAt = now
    }
    if (enabledChanged && nextEnabled && loopProgress?.reason === 'safety_limit') {
      $set.loopProgress = { runs: loopProgress.runs, budgetUsed: 0 }
    }
    if (
      loopChanged &&
      loopProgress &&
      loopSchedule.maxRuns !== undefined &&
      loopProgress.runs >= loopSchedule.maxRuns
    ) {
      $set.enabled = false
      $set.loopProgress = { ...loopProgress, reason: 'run_limit' }
    }
  }
  // Any edit invalidates a pending occurrence. A turn that already started
  // can still report its result, even when its schedule has since been paused.
  if (
    trigger.projectBinding &&
    trigger.projectDelivery &&
    ['waiting', 'preparing', 'queued'].includes(trigger.projectDelivery.state)
  ) {
    $set.projectDelivery = {
      state: 'blocked',
      at: $set.updatedAt,
      reason: nextEnabled
        ? 'Schedule changed before delivery.'
        : 'The scheduled delivery was cancelled.',
    }
  }
  const currentConfigRevision = trigger.configRevision ?? 0
  const updated: AgentTrigger = {
    ...trigger,
    ...$set,
    configRevision: currentConfigRevision + 1,
  }

  if (loopChanged) delete updated.loopPacing
  if (mailChanged && trigger.proactive) {
    delete (updated as Record<string, unknown>)['proactive.mail']
    updated.proactive = { ...trigger.proactive, mail }
  }

  // Re-assert the revision in the same write, so an update that raced another
  // edit or a deletion cannot apply on top of it.
  const update: UpdateFilter<AgentTrigger> = { $set }
  const $unset: Record<string, true> = {}

  // A missed-run marker belongs to the schedule it was raised for.
  if (cronChanged || timeZoneChanged || enabledChanged) $unset.missedRunAt = true
  // The reason it was paused for, which its owner has now acted on.
  if ((enabledChanged && nextEnabled) || executorChanged) {
    $unset.executionAuthorizationError = true
    delete updated.executionAuthorizationError
  }
  if (
    isSessionRoutine(trigger.triggerType) &&
    (heartbeatChanged || loopChanged || enabledChanged || executorChanged)
  ) {
    $unset.heartbeatRequested = true
    $unset.heartbeatOccurrence = true
    $unset.heartbeatWaiting = true
    $unset.heartbeatDeferredUntil = true
  }
  if (loopChanged) $unset.loopPacing = true
  if (Object.keys($unset).length > 0) {
    update.$unset = $unset
  }
  update.$inc = { configRevision: 1 }
  const written = await writeTrigger(
    { before: trigger, after: updated, by: changedBy(actor) },
    async (session) =>
      (
        await agentTriggers().updateOne(
          {
            _id,
            ...triggerConfigRevisionFilter(currentConfigRevision),
            ...(trigger.projectBinding
              ? { 'projectDelivery.at': trigger.projectDelivery?.at ?? { $exists: false } }
              : {}),
            ...(loop || groupRoutineExecutor
              ? {
                  heartbeatNextAt: trigger.heartbeatNextAt ?? { $exists: false },
                  'heartbeatRun.streamId': trigger.heartbeatRun?.streamId ?? { $exists: false },
                }
              : {}),
          },
          update,
          { session },
        )
      ).matchedCount > 0,
  )

  if (!written) {
    const current = await agentTriggers().findOne({ _id })

    throw new AppError(
      current ? 409 : 404,
      current ? 'trigger_changed' : 'not_found',
      current
        ? 'Trigger configuration changed concurrently; reload it and retry'
        : 'Trigger not found',
    )
  }
  if ((trigger.enabled && !updated.enabled) || executorChanged) {
    await cancelRoutineRun(trigger).catch((error: unknown) => {
      logError('agent.routine.cancel_failed', error, { trigger_id: triggerId })
    })
  }

  const reconcileCron =
    trigger.triggerType === 'cron' &&
    (cronChanged || timeZoneChanged || enabledChanged || Boolean(trigger.onceAt))

  try {
    if (reconcileCron) {
      const expression = updated.cronExpression

      if (updated.enabled && updated.onceAt)
        await (await import('../trigger-scheduler')).scheduleOneTime(updated)
      else if (updated.enabled && expression)
        await scheduleCronTrigger(triggerId, expression, updated.timeZone)
      else await unscheduleCronTrigger(triggerId)

      // If the row was deleted or changed while BullMQ was updating, the
      // other write wins: remove any schedule this call may just have created.
      const stillCurrent = await agentTriggers().findOne(
        { _id, ...triggerConfigRevisionFilter(currentConfigRevision + 1) },
        { projection: { _id: 1 } },
      )

      if (!stillCurrent) {
        await unscheduleCronTrigger(triggerId)
        throw new AppError(
          409,
          'trigger_changed',
          'Trigger changed concurrently; reload it and retry',
        )
      }
    }
  } catch (err) {
    await rollbackTriggerUpdate({
      _id,
      triggerId,
      trigger,
      updated,
      currentConfigRevision,
      reconcileCron,
    })
    throw err
  }

  return serializeTrigger(updated)
}
