import { logError } from '@/lib/observability'
import { HEADLESS_TURN_DEADLINE_MS } from '@/routes/agent/constants'
import { trackAgentProducer } from './producer-drain'
import { reconcileLostHeartbeat } from './routine-heartbeat'
import { agentTriggers } from './trigger-db'
import { SESSION_ROUTINE_TYPES } from './trigger-db-types'
import type { ObjectId } from 'mongodb'

import { admitHeartbeat } from './routine-heartbeat-dispatch'

async function sweep(running: Set<string>, scan: { after?: ObjectId }, stopped: () => boolean) {
  const now = new Date()
  const triggers = agentTriggers()
  const stale = await triggers
    .find({
      triggerType: { $in: [...SESSION_ROUTINE_TYPES] },
      $or: [
        {
          'heartbeatRun.dispatchedAt': { $exists: false },
          'heartbeatRun.startedAt': { $lt: new Date(now.getTime() - 120_000) },
        },
        {
          'heartbeatRun.dispatchedAt': { $exists: true },
          'heartbeatRun.startedAt': {
            $lt: new Date(now.getTime() - HEADLESS_TURN_DEADLINE_MS - 120_000),
          },
        },
      ],
    })
    .limit(32)
    .toArray()

  for (const row of stale)
    if (row.heartbeatRun && !running.has(row.heartbeatRun.streamId))
      await reconcileLostHeartbeat(row)
  if (stopped() || running.size >= 3) return
  const due = await triggers
    .find({
      ...(scan.after ? { _id: { $gt: scan.after } } : {}),
      triggerType: { $in: [...SESSION_ROUTINE_TYPES] },
      enabled: true,
      heartbeatRun: { $exists: false },
      $and: [
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
        { $or: [{ heartbeatNextAt: { $lte: now } }, { heartbeatRequested: true }] },
        {
          $or: [
            { heartbeatDeferredUntil: { $exists: false } },
            { heartbeatDeferredUntil: { $lte: now } },
          ],
        },
      ],
    })
    .sort({ _id: 1 })
    .limit(32)
    .toArray()

  for (const row of due) {
    if (stopped() || running.size >= 3) return
    // Advance past checks that cannot run without changing their scheduled times.
    scan.after = row._id
    await admitHeartbeat(row, running, stopped).catch((error: unknown) =>
      logError('agent.heartbeat.dispatch_failed', error, { trigger_id: row._id?.toHexString() }),
    )
  }
  if (due.length < 32) delete scan.after
}

export function startRoutineHeartbeats() {
  const running = new Set<string>()
  const scan: { after?: ObjectId } = {}
  let stopped = false
  let sweeping = false
  const timer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    void trackAgentProducer(() => sweep(running, scan, () => stopped))
      .catch((error: unknown) => logError('agent.heartbeat.sweep_failed', error))
      .finally(() => {
        sweeping = false
      })
  }, 1000)

  return () => {
    stopped = true
    clearInterval(timer)
  }
}
