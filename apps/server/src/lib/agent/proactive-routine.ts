import { isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { assertTriggerAccess } from './trigger-access'
import { agentTriggers } from './trigger-db'
import {
  NOT_URGENT_HISTORY,
  PROACTIVE_INSTRUCTIONS,
  PROACTIVE_INTERVAL_SECONDS,
  PROACTIVE_ROUTINE_NAME,
  proactiveDedupeKey,
} from './proactive'

import type { TriggerActor } from './trigger-access'

/**
 * Give a Bot its hourly proactive check-in. Idempotent through the dedupe key;
 * a failure is logged and never blocks creating the Bot.
 */
export async function ensureProactiveRoutine(args: {
  userId: string
  teamId: string
  sessionId: string
  timeZone?: string
}) {
  try {
    // Lazy: the trigger service imports the Bot modules that call this.
    const { createTrigger } = await import('./trigger-service/create')
    return await createTrigger(
      {
        name: PROACTIVE_ROUTINE_NAME,
        triggerType: 'heartbeat',
        heartbeatIntervalSeconds: PROACTIVE_INTERVAL_SECONDS,
        timeZone: args.timeZone && isValidTimeZone(args.timeZone) ? args.timeZone : 'UTC',
        targetSessionId: args.sessionId,
        messageTemplate: PROACTIVE_INSTRUCTIONS,
        dedupeKey: proactiveDedupeKey(args.sessionId),
      },
      {
        userId: args.userId,
        teamId: args.teamId,
        sessionId: args.sessionId,
        source: 'automation',
        sourceContext: { sessionId: args.sessionId },
      },
    )
  } catch (error) {
    logError('agent.proactive.ensure_failed', error, { session_id: args.sessionId })
    return null
  }
}

/**
 * The owner marks a proactive topic "not urgent": later urgent reports on it
 * count as normal, and the Bot sees the mark in its check-in context.
 */
export async function markProactiveNotUrgent(
  triggerId: string,
  actor: TriggerActor,
  topicKey: unknown,
) {
  const { findManagedTrigger, parseTriggerId, serializeTrigger } = await import(
    './trigger-service/shared'
  )
  const _id = parseTriggerId(triggerId)
  const trigger = await findManagedTrigger(_id)
  await assertTriggerAccess(trigger, actor, 'manage')
  const key = typeof topicKey === 'string' ? topicKey.trim() : ''
  if (!trigger.proactive || !key || key.length > 200)
    throw new AppError(400, 'invalid_request', 'topicKey must name a topic of a proactive Routine')
  await agentTriggers().updateOne(
    { _id, proactive: { $exists: true }, 'proactive.notUrgent.key': { $ne: key } },
    {
      $push: {
        'proactive.notUrgent': { $each: [{ key, at: new Date() }], $slice: -NOT_URGENT_HISTORY },
      },
    },
  )
  return serializeTrigger((await agentTriggers().findOne({ _id })) ?? trigger)
}
