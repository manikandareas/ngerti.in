import { AppError } from '@/lib/errors'

import { proactiveSendBlocked } from './proactive'
import { verifiedTurn } from './verified-turn'

import type { HeartbeatScope } from './routine-heartbeat'

/**
 * Refuses a connected-app tool that would send, change or delete something for the
 * user while the turn is proactive (a check-in or a Goal the Bot started), including after
 * recording a finding. A person's own turn is never refused.
 */
export async function assertProactiveMaySend(
  scope: HeartbeatScope,
  streamId: string | undefined,
  tool: string,
  actorId = scope.ownerId,
  turnKey?: string,
) {
  if (!proactiveSendBlocked(tool)) return
  const turn = await verifiedTurn(scope, streamId, actorId, turnKey).catch(() => null)

  if (turn?.kind === 'ordinary') return
  throw new AppError(
    403,
    'proactive_send_blocked',
    'Sending, changing or deleting requires a verified non-proactive turn. Prepare a draft and ask the user.',
  )
}
