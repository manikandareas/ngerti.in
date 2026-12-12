import { isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import {
  NOT_URGENT_HISTORY,
  PROACTIVE_INSTRUCTIONS,
  PROACTIVE_INTERVAL_SECONDS,
  PROACTIVE_ROUTINE_NAME,
  proactiveDedupeKey,
} from './proactive'
import {
  activeWatches,
  confirmWatch,
  deleteWatch,
  watchCapacity,
  watchView,
} from './proactive-watches'
import { assertTriggerAccess } from './trigger-access'
import { agentTriggers } from './trigger-db'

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
  receipt?: import('./proactive-store').StoredReport,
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
  const delivered =
    receipt?.status === 'delivered' &&
    receipt.teamId === trigger.teamId &&
    receipt.ownerId === trigger.userId &&
    receipt.sourceBotId === trigger.targetSessionId &&
    receipt.topic === key &&
    receipt.priority === 'urgent'

  if (
    !delivered &&
    !trigger.proactive.topics?.some((topic) => topic.key === key && topic.priority === 'urgent')
  )
    throw new AppError(404, 'not_found', 'This alert is no longer available.')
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

/** The Bot behind a proactive Routine the actor may manage: its watches are managed there. */
async function managedProactiveBot(triggerId: string, actor: TriggerActor) {
  const { findManagedTrigger, parseTriggerId } = await import('./trigger-service/shared')
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'manage')
  if (!trigger.proactive || !trigger.targetSessionId)
    throw new AppError(400, 'invalid_request', 'Watches belong to a proactive Routine')

  return { sessionId: trigger.targetSessionId, teamId: trigger.teamId, userId: trigger.userId }
}

export async function listProactiveWatches(triggerId: string, actor: TriggerActor) {
  const { sessionId, teamId, userId } = await managedProactiveBot(triggerId, actor)
  const { botMonitoring } = await import('../proactive-monitoring')
  const watches = (await activeWatches(sessionId)).map(watchView)

  return {
    watches,
    capacity: watchCapacity(watches.length),
    monitoring: teamId ? await botMonitoring(teamId, userId, sessionId) : undefined,
  }
}

export async function confirmProactiveWatch(
  triggerId: string,
  actor: TriggerActor,
  watchId: string,
) {
  return confirmWatch((await managedProactiveBot(triggerId, actor)).sessionId, watchId)
}

export async function deleteProactiveWatch(
  triggerId: string,
  actor: TriggerActor,
  watchId: string,
) {
  return deleteWatch((await managedProactiveBot(triggerId, actor)).sessionId, watchId)
}
