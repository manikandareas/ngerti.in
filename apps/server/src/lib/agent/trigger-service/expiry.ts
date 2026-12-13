import { logError, logEvent } from '@/lib/observability'

import { agentTriggers, triggerConfigRevisionFilter } from '../trigger-db'
import { writeTrigger } from '../trigger-history'

/**
 * Expiry sweep: disable enabled triggers whose expiresAt has passed and pull
 * their cron schedules. Idempotent; invoked hourly by the trigger scheduler.
 */
export async function sweepExpiredTriggers(
  now: Date,
  unscheduleCronTrigger: (id: string) => Promise<void>,
): Promise<number> {
  const expired = await agentTriggers()
    .find({ enabled: true, expiresAt: { $lte: now } })
    .toArray()

  for (const trigger of expired) {
    if (!trigger._id) continue
    const triggerId = trigger._id.toString()

    await writeTrigger(
      {
        before: trigger,
        after: { ...trigger, enabled: false },
        by: { actorId: 'system', via: 'expiry' },
        reason: 'It expired',
      },
      async (session) =>
        (
          await agentTriggers().updateOne(
            {
              _id: trigger._id,
              enabled: true,
              ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
            },
            { $set: { enabled: false, updatedAt: now }, $inc: { configRevision: 1 } },
            { session },
          )
        ).modifiedCount > 0,
    )
    if (trigger.triggerType === 'cron') {
      await unscheduleCronTrigger(triggerId).catch((err: unknown) => {
        logError('agent.trigger.expiry_unschedule_failed', err, { trigger_id: triggerId })
      })
    }
    logEvent('info', 'agent.trigger.expired', {
      trigger_id: triggerId,
      trigger_name: trigger.name,
      source: trigger.source ?? 'user',
    })
  }

  return expired.length
}
