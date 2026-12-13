import { SESSION_ROUTINE_TYPES } from './trigger-db-types'

export type HeartbeatScope = { teamId: string; sessionId: string; ownerId: string }

export function heartbeatBinding(scope: HeartbeatScope, streamId: string) {
  return {
    teamId: scope.teamId,
    userId: scope.ownerId,
    $or: [
      { targetSessionId: scope.sessionId, groupRoutineExecutor: { $exists: false } },
      { 'heartbeatRun.sessionId': scope.sessionId },
    ],
    triggerType: { $in: [...SESSION_ROUTINE_TYPES] },
    'heartbeatRun.streamId': streamId,
  }
}

/** Coalesce missed opportunities into the latest scheduled occurrence. */
export function heartbeatWindow(due: Date, now: Date, intervalSeconds: number) {
  const interval = intervalSeconds * 1000
  const scheduledFor = new Date(now.getTime() - ((now.getTime() - due.getTime()) % interval))

  return { scheduledFor, nextAt: new Date(scheduledFor.getTime() + interval) }
}
