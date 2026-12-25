import { isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { isCloud } from '@/lib/instance/cloud'
import { logError } from '@/lib/observability'
import {
  localClock,
  nextActiveSlot,
  PROACTIVE_INSTRUCTIONS,
  PROACTIVE_INTERVAL_SECONDS,
  PROACTIVE_ROUTINE_NAME,
  proactiveDedupeKey,
  withinActiveHours,
} from './proactive'

import type { TriggerActor } from './trigger-access'
import type { AgentTrigger } from './trigger-db'

export async function approveCloudCheck(
  actor: TriggerActor,
  trigger: AgentTrigger,
  placement: string | undefined,
  interval = PROACTIVE_INTERVAL_SECONDS,
) {
  if (!isCloud()) return
  const { teamId, userId: owner } = trigger
  const request = typeof actor === 'string' ? { userId: actor } : actor

  if (request.userId !== owner || request.sessionId || request.via)
    throw new AppError(403, 'forbidden', 'Only the owner can enable these check-ins.')
  if (!teamId || !placement)
    throw new AppError(
      409,
      'routine_binding_changed',
      'Choose a Computer before enabling check-ins.',
    )

  const { proactiveOwners, ownerKey } = await import('./chief-store')
  const settings = await proactiveOwners().findOne({ _id: ownerKey({ teamId, ownerId: owner }) })

  if (!settings)
    throw new AppError(
      409,
      'settings_changed',
      'Review communication hours before enabling check-ins.',
    )
  const { activeHours, timeZone } = settings
  const first = new Date(Date.now() + interval * 1000)
  const heartbeatNextAt = withinActiveHours(localClock(first, timeZone), activeHours)
    ? first
    : nextActiveSlot(first, interval, activeHours, timeZone)

  return { 'proactive.cloudApproval': placement, heartbeatNextAt }
}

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
        // Hosted check-ins are offered paused before an account or payer is selected.
        ...(isCloud() ? { enabled: false } : {}),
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
