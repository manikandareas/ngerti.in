import { AppError } from '@/lib/errors'

import { proactiveSendBlocked } from './proactive'
import { proactiveTurnHidden } from './routine-heartbeat'

import type { HeartbeatScope } from './routine-heartbeat'

/**
 * Refuses a connected-app tool that would send, change or delete something for the
 * user while the turn is proactive (a check-in or a Goal the Bot started), even after
 * proactive_report let it speak. A person's own turn is never refused.
 */
export async function assertProactiveMaySend(
  scope: HeartbeatScope,
  streamId: string | undefined,
  tool: string,
) {
  if (!streamId || !proactiveSendBlocked(tool)) return
  if ((await proactiveTurnHidden(scope, streamId)) === null) return
  throw new AppError(
    403,
    'proactive_send_blocked',
    'A proactive turn cannot send, change or delete on the user’s behalf. Prepare a draft and ask the user.',
  )
}
