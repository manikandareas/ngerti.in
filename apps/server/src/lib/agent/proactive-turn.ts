import { proactiveDedupeKey } from './proactive'
import { agentTriggers } from './trigger-db'

import type { HeartbeatScope } from './routine-heartbeat'

/** Whether `streamId` is the running check of this Bot's proactive Routine. */
export async function isProactiveTurn(scope: HeartbeatScope, streamId: string) {
  return !!(await agentTriggers().findOne(
    {
      teamId: scope.teamId,
      userId: scope.ownerId,
      targetSessionId: scope.sessionId,
      dedupeKey: proactiveDedupeKey(scope.sessionId),
      enabled: true,
      'heartbeatRun.streamId': streamId,
    },
    { projection: { _id: 1 } },
  ))
}
