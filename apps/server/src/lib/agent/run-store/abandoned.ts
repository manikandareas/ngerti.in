import { RUNTIME_HANDOFFS_KEY } from '@/lib/claude-code-preview/runtime-handoff-store'
import { logError, logEvent } from '@/lib/observability'
import { redisEnabled, withRedis } from '@/lib/redis'
import {
  ABANDONED_GUARD_GRACE_MS,
  ACTIVE_RUN_TTL_SEC,
  activeRunKey,
  activeRunMember,
  ACTIVE_RUNS_KEY,
  OWNER_TTL_SEC,
  ownerKey,
} from './shared'

/** True when the guard hash has outlived the replica that wrote it. Two signals,
 *  both read off Redis's own clock rather than any replica's wall clock:
 *
 *  - the per-stream owner lease is gone (nothing refreshed it for OWNER_TTL_SEC);
 *  - the hash's own TTL has decayed past the grace, proving the heartbeat that
 *    would have pushed it back to ACTIVE_RUN_TTL_SEC has stopped.
 *
 *  Requiring both is what makes a Sentinel failover safe: a failover that loses
 *  the recently-written owner key still leaves a freshly-refreshed hash TTL, so a
 *  live run is never swept out from under itself.
 *
 *  The two reads are deliberately not atomic: a run that starts between them can
 *  only make the guard look *more* alive, and the sweep itself re-checks streamId
 *  under a compare-and-delete, so a newer run's hash is never dropped. */
async function guardIsAbandoned(
  userId: string,
  sessionId: string,
  streamId: string,
): Promise<boolean> {
  if (await withRedis((c) => c.get(ownerKey(userId, streamId)))) return false
  const pttl = Number(await withRedis((c) => c.pttl(activeRunKey(userId, sessionId))))

  // -1 (no expiry set) and -2 (key vanished) are not evidence of a stalled
  // heartbeat; leave those alone rather than sweeping on a surprise.
  if (!Number.isFinite(pttl) || pttl < 0) return false

  return pttl <= ACTIVE_RUN_TTL_SEC * 1_000 - ABANDONED_GUARD_GRACE_MS
}

/** Drop a guard whose owner is provably gone, so the next message in the thread
 *  opens a turn instead of being told the session is busy. Compare-and-delete on
 *  streamId: a newer run's hash must never be swept by a stale reader. */
async function sweepAbandonedGuard(
  userId: string,
  sessionId: string,
  streamId: string,
): Promise<boolean> {
  const aKey = activeRunKey(userId, sessionId)

  try {
    const swept = await withRedis((c) =>
      c.eval(
        `
          if redis.call('HGET', KEYS[1], 'streamId') ~= ARGV[1] then return 0 end
          if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
          local ttl = redis.call('PTTL', KEYS[1])
          if ttl < 0 or ttl > tonumber(ARGV[2]) then return 0 end
          local team = redis.call('HGET', KEYS[1], 'teamId')
          if team and team ~= '' then
            local actor = redis.call('HGET', KEYS[1], 'actorUserId')
            redis.call('HSETNX', KEYS[3], team .. ':' .. ARGV[4], cjson.encode({
              teamId = team, conversationId = ARGV[4], ownerUserId = ARGV[3],
              actorUserId = actor or ARGV[3], locale = 'en-US',
              at = tonumber(ARGV[5]), abandonedStreamId = ARGV[1]
            }))
          end
          redis.call('SREM', KEYS[4], ARGV[6])
          return redis.call('DEL', KEYS[1])
        `,
        4,
        aKey,
        ownerKey(userId, streamId),
        RUNTIME_HANDOFFS_KEY,
        ACTIVE_RUNS_KEY,
        streamId,
        ACTIVE_RUN_TTL_SEC * 1_000 - ABANDONED_GUARD_GRACE_MS,
        userId,
        sessionId,
        Date.now(),
        activeRunMember(userId, sessionId),
      ),
    )

    logEvent('warn', 'agent.run.busy_guard_swept', {
      user_id: userId,
      session_id: sessionId,
      stream_id: streamId,
      redis_active_key: aKey,
      swept: swept === 1,
      abandoned_grace_ms: ABANDONED_GUARD_GRACE_MS,
    })

    return swept === 1
  } catch (err) {
    logError('agent.run.busy_guard_sweep_failed', err, {
      user_id: userId,
      session_id: sessionId,
      stream_id: streamId,
      redis_active_key: aKey,
    })

    return false
  }
}

export async function getActiveAgentRunForSession(userId: string, sessionId: string) {
  if (!redisEnabled()) return null
  const aKey = activeRunKey(userId, sessionId)
  const result = await withRedis((c) =>
    c.hmget(aKey, 'streamId', 'startedAt', 'actorUserId', 'runtimeOwned', 'deferredHeartbeat'),
  )

  if (!result) return null
  const [streamId, startedAt = null, actorUserId = null, runtimeOwned, deferredHeartbeat] = result

  if (!streamId) return null
  if (await guardIsAbandoned(userId, sessionId, streamId)) {
    if (await sweepAbandonedGuard(userId, sessionId, streamId)) return null
  }

  return {
    streamId,
    startedAt,
    actorUserId,
    runtimeOwned: runtimeOwned === '1',
    ...(deferredHeartbeat === '1' ? { deferredHeartbeat: true } : {}),
  }
}
