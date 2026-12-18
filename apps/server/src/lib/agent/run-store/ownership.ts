import { holdCodeQueue } from '@/lib/agent/code-queue'
import { publishRunRelease } from '@/lib/agent/conversation-watch'
import { sessionReleased } from '@/lib/agent/session-released'
import { redisEnabled, replicaId, withRedis } from '@/lib/redis'
import { trackGuardWrite } from './guards'
import {
  ACTIVE_RUN_TTL_SEC,
  activeRunKey,
  activeRunMember,
  ACTIVE_RUNS_KEY,
  CANCELLATION_REQUEST_TTL_SEC,
  cancellationKey,
  OWNER_HEARTBEAT_MS,
  OWNER_TTL_SEC,
  ownerKey,
  RUN_KEY_TTL_SEC,
  streamKey,
} from './shared'
import { traceRunStoreError } from './trace'

export { getActiveAgentRunForSession } from './abandoned'
/** Mark this replica as the live owner of an agent run and start refreshing
 *  the lease. Returns a function that releases ownership. */
export function startAgentRunOwnership(
  userId: string,
  sessionId: string,
  streamId: string,
  options: {
    onCancellationRequested?: () => void
    heartbeatMs?: number
    actorUserId?: string
    teamId?: string
    runtimeOwned?: boolean
    deferredHeartbeat?: () => boolean
  } = {},
): () => void {
  const released = () => {
    sessionReleased(userId, sessionId)
    if (!options.deferredHeartbeat?.())
      void publishRunRelease(userId, sessionId).catch(() => undefined)
  }
  if (!redisEnabled()) return released
  const key = streamKey(userId, streamId)
  const oKey = ownerKey(userId, streamId)
  const aKey = activeRunKey(userId, sessionId)
  const cKey = cancellationKey(userId, streamId)
  const onCancellationRequested = options.onCancellationRequested
  const heartbeatMs = options.heartbeatMs ?? OWNER_HEARTBEAT_MS
  const state = { released: false, cancellationDelivered: false }
  const cancellationStillPending = () => !state.released && !state.cancellationDelivered

  // A turn the runtime started fills a free guard but never takes one over
  // from a backend turn, so the guard keeps naming the turn that claimed it.
  const setField = options.runtimeOwned ? 'hsetnx' : 'hset'
  const member = activeRunMember(userId, sessionId)
  const write = () =>
    withRedis((c) =>
      c
        .multi()
        .set(oKey, replicaId, 'EX', OWNER_TTL_SEC)
        [setField](aKey, 'streamId', streamId)
        [setField](aKey, 'actorUserId', options.actorUserId ?? userId)
        [setField](aKey, 'teamId', options.teamId ?? '')
        [setField](aKey, 'runtimeOwned', options.runtimeOwned ? '1' : '0')
        [setField](aKey, 'deferredHeartbeat', options.deferredHeartbeat?.() ? '1' : '0')
        .hsetnx(aKey, 'startedAt', String(Date.now()))
        // The hash rides the heartbeat, so a live run keeps refreshing it; only
        // an unreleased run lets it lapse (self-healing the lock).
        .expire(aKey, ACTIVE_RUN_TTL_SEC)
        .sadd(ACTIVE_RUNS_KEY, member)
        // The resumable SSE buffer stays attachable for the full 2h window.
        .expire(key, RUN_KEY_TTL_SEC)
        .exec(),
    )

  const heartbeat = async () => {
    await write()
    if (!cancellationStillPending() || !onCancellationRequested) return
    const requested = await withRedis((c) => c.get(cKey))

    if (!requested || !cancellationStillPending()) return
    await holdCodeQueue(userId, sessionId, streamId)
    if (!cancellationStillPending()) return
    state.cancellationDelivered = true
    await withRedis((c) => c.del(cKey))
    onCancellationRequested()
  }

  void heartbeat().catch((err: unknown) => {
    traceRunStoreError(
      'agent.run.redis_owner_heartbeat_failed',
      err,
      { userId, sessionId, streamId },
      {
        redis_stream_key: key,
        redis_owner_key: oKey,
        redis_active_key: aKey,
        owner_ttl_sec: OWNER_TTL_SEC,
      },
    )
  })
  const timer = setInterval(() => {
    void heartbeat().catch((err: unknown) => {
      traceRunStoreError(
        'agent.run.redis_owner_heartbeat_failed',
        err,
        { userId, sessionId, streamId },
        {
          redis_stream_key: key,
          redis_owner_key: oKey,
          redis_active_key: aKey,
          owner_ttl_sec: OWNER_TTL_SEC,
        },
      )
    })
  }, heartbeatMs)

  return () => {
    if (state.released) return
    state.released = true
    clearInterval(timer)
    const release = withRedis(async (c) => {
      const current = await c.get(oKey)

      if (current === replicaId) await c.del(oKey)
      await c.del(cKey)
      await c.eval(
        `
          local current = redis.call('HGET', KEYS[1], ARGV[1])
          if current == ARGV[2] then
            redis.call('SREM', KEYS[2], ARGV[3])
            return redis.call('DEL', KEYS[1])
          end
          return 0
        `,
        2,
        aKey,
        ACTIVE_RUNS_KEY,
        'streamId',
        streamId,
        member,
      )
    })

    // finishAgentRun() calls this synchronously right after flipping run.done, so
    // the drainer always observes a terminating run's release as already in
    // flight — tracking it is what lets shutdown wait for the DEL to land.
    trackGuardWrite(release)
    // Only once the active-run hash is gone can the next turn claim the session.
    void release.catch(() => undefined).then(released)
    void release.catch((err: unknown) => {
      traceRunStoreError(
        'agent.run.redis_owner_release_failed',
        err,
        { userId, sessionId, streamId },
        {
          redis_stream_key: key,
          redis_owner_key: oKey,
          redis_active_key: aKey,
        },
      )
    })
  }
}

export async function requestAgentRunCancellation(
  userId: string,
  streamId: string,
): Promise<boolean> {
  if (!redisEnabled()) return false
  const owner = await withRedis((c) => c.get(ownerKey(userId, streamId)))

  if (!owner) return false
  const stored = await withRedis((c) =>
    c.set(cancellationKey(userId, streamId), replicaId, 'EX', CANCELLATION_REQUEST_TTL_SEC),
  )

  return stored === 'OK'
}
