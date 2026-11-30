import { logError } from '@/lib/observability'
import { AppError } from '@/lib/errors'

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
): Promise<{ name: string }> {
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'manage')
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

  void executeTrigger(trigger, payload, { runKind: 'manual' }).catch((err: unknown) => {
    logError('agent.trigger.test_fire_failed', err, { trigger_id: triggerId })
  })

  return { name: trigger.name }
}
