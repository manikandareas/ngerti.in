import { isValidTimeZone } from '@/lib/cron'
import { logError } from '@/lib/observability'
import {
  PROACTIVE_INSTRUCTIONS,
  PROACTIVE_INTERVAL_SECONDS,
  PROACTIVE_ROUTINE_NAME,
  proactiveDedupeKey,
} from './proactive'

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
