import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { occurrenceId } from '../proactive-store'
import { assertTriggerAccess } from '../trigger-access'
import { agentTriggers, triggerConfigRevisionFilter } from '../trigger-db'
import { isSessionRoutine } from '../trigger-db-types'
import { executeTrigger } from '../trigger-executor'

import { findManagedTrigger, parseTriggerId } from './shared'

import type { TriggerActor } from '../trigger-access'

/**
 * Fire a trigger now for verification: the fire is queued into its bound Task.
 * Fire-and-forget, matching the public /webhooks/:id endpoint — returning
 * means execution kicked off in the background, NOT that the agent turn
 * finished (which can take minutes).
 * `payloadOverride` substitutes the webhook payload; cron triggers ignore it.
 */
export async function testFireTrigger(
  triggerId: string,
  actor: TriggerActor,
  payloadOverride?: unknown,
  requestId?: string,
): Promise<{ name: string }> {
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'manage')
  if (trigger.projectBinding?.continueAtReset)
    throw new AppError(
      409,
      'usage_reset_scheduled',
      'This continuation can only run once at the confirmed reset time.',
    )
  if (trigger.proactive) {
    if (typeof actor !== 'string' && actor.sessionId)
      throw new AppError(403, 'owner_required', 'Only the owner can request a manual check.')
    const key = occurrenceId(trigger.userId, trigger.teamId, triggerId, requestId ?? randomUUID())
    const saved = await agentTriggers().updateOne(
      {
        _id: trigger._id,
        enabled: true,
        ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
        heartbeatRequestKeys: { $ne: key },
        heartbeatRequested: { $ne: true },
        heartbeatRun: { $exists: false },
      },
      {
        $set: { heartbeatRequested: true, heartbeatOccurrence: key },
        $unset: { heartbeatDeferredUntil: '', heartbeatWaiting: '' },
        $push: { heartbeatRequestKeys: { $each: [key], $slice: -32 } },
      },
    )

    if (!saved.matchedCount) {
      const current = await agentTriggers().findOne({ _id: trigger._id, enabled: true })

      if (
        !current ||
        !(
          current.heartbeatRequestKeys?.includes(key) ||
          current.heartbeatRequested ||
          current.heartbeatRun?.manual
        )
      )
        throw new AppError(409, 'routine_unavailable', 'Wait for the current check to finish.')
      // An overlapping click from another device joins the active request.
      if (!current.heartbeatRequestKeys?.includes(key))
        await agentTriggers().updateOne(
          { _id: trigger._id, heartbeatRequestKeys: { $ne: key } },
          { $push: { heartbeatRequestKeys: { $each: [key], $slice: -32 } } },
        )
    }

    return { name: trigger.name }
  }
  if (isSessionRoutine(trigger.triggerType)) {
    const saved = await agentTriggers().updateOne(
      {
        _id: trigger._id,
        enabled: true,
        ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
        heartbeatRun: { $exists: false },
      },
      { $set: { heartbeatRequested: true } },
    )

    if (!saved.matchedCount)
      throw new AppError(
        409,
        'routine_unavailable',
        'Enable the Routine and wait for the current check to finish',
      )

    return { name: trigger.name }
  }

  const payload =
    trigger.triggerType === 'webhook'
      ? (payloadOverride ?? { event: 'test_fire', firedAt: new Date().toISOString() })
      : undefined

  void executeTrigger(trigger, payload, {
    runKind: 'manual',
    ...(trigger.projectBinding && requestId ? { fireId: requestId } : {}),
  }).catch((err: unknown) => {
    logError('agent.trigger.test_fire_failed', err, { trigger_id: triggerId })
  })

  return { name: trigger.name }
}
