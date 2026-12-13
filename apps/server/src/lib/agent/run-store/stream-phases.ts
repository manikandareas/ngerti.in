import { errorTelemetryProperties } from '@/lib/observability'
import { getRedis, withRedis } from '@/lib/redis'

import {
  OWNER_TTL_SEC,
  parseEntries,
  RESUME_ATTACH_GRACE_MS,
  RESUME_ATTACH_ORPHAN_PROBES,
  RESUME_ATTACH_RETRY_MS,
  sleep,
  STREAM_DONE_NEEDLE,
  TAIL_BLOCK_MS,
} from './shared'
import { runStoreErrorFrame, traceRunStoreError, traceRunStoreEvent } from './trace'

import type { ParsedEntry } from './shared'
import type { AgentRunStoreTrace } from './trace'

export type StreamResumeState = {
  closed: boolean
  lastId: string
  sawDone: boolean
  ownerSeenAt: number
  emittedFrames: number
  emittedBytes: number
  heartbeatCount: number
}

export type StreamResumeContext = {
  key: string
  oKey: string
  startIndex: number
  startedAt: number
  trace: AgentRunStoreTrace | undefined
  state: StreamResumeState
  emit: (frame: string) => void | Promise<void>
  close: (reason: string, extras?: Record<string, unknown>) => void
}

const replayBatchSize = 64

async function verifyReplayEntry(ctx: StreamResumeContext, entry: ParsedEntry) {
  if (!ctx.trace?.sessionId || entry.sessionId === ctx.trace.sessionId) return true
  await ctx.emit(
    runStoreErrorFrame('stream_unresumable', 'Agent run stream is no longer available', ctx.trace, {
      reason: 'stream_session_not_verified',
    }),
  )
  await ctx.emit(`data: ${JSON.stringify({ type: STREAM_DONE_NEEDLE })}\n\n`)
  ctx.close('stream_session_not_verified')

  return false
}

// 1. Backfill history from index `startIndex` onward. A live run may
// briefly miss a Redis probe during Sentinel reconnects or before the
// owner has mirrored the first frame, so do the wait inside the already
// opened SSE response instead of returning an HTTP 409 to the client.
// A resume past frame 0 saw the stream exist, so a missing one has expired
// and waiting cannot bring it back (#3713).
export async function backfillAgentRunHistory(ctx: StreamResumeContext): Promise<void> {
  const { key, oKey, startIndex, startedAt, trace, state, emit, close } = ctx
  const attachDeadline = Date.now() + RESUME_ATTACH_GRACE_MS
  let owner: string | null = null
  let orphanProbes = 0

  while (!state.closed) {
    const probe = await withRedis(async (c) => Promise.all([c.exists(key), c.get(oKey)]))

    if (probe) {
      const [exists, currentOwner] = probe

      owner = currentOwner
      if (owner) state.ownerSeenAt = Date.now()
      if (exists) {
        traceRunStoreEvent('info', 'agent.run.redis_resume.backfill_started', trace, {
          redis_stream_key: key,
          redis_owner_key: oKey,
          resume_from: startIndex,
          owner_present_at_start: Boolean(owner),
          owner_replica_id: owner ?? undefined,
          attach_wait_ms: Date.now() - startedAt,
        })
        break
      }
      if (startIndex === 0 && state.ownerSeenAt === 0) orphanProbes += 1
      traceRunStoreEvent('warn', 'agent.run.redis_resume.stream_missing_waiting', trace, {
        redis_stream_key: key,
        redis_owner_key: oKey,
        resume_from: startIndex,
        owner_present: Boolean(owner),
        orphan_probes: orphanProbes,
        attach_wait_ms: Date.now() - startedAt,
        attach_grace_ms: RESUME_ATTACH_GRACE_MS,
      })
    } else {
      traceRunStoreEvent('warn', 'agent.run.redis_resume.probe_failed_waiting', trace, {
        redis_stream_key: key,
        redis_owner_key: oKey,
        resume_from: startIndex,
        attach_wait_ms: Date.now() - startedAt,
        attach_grace_ms: RESUME_ATTACH_GRACE_MS,
      })
    }
    const orphanConfirmed = orphanProbes >= RESUME_ATTACH_ORPHAN_PROBES
    const expired = Boolean(probe) && startIndex > 0

    if (expired || orphanConfirmed || Date.now() >= attachDeadline) {
      traceRunStoreEvent('error', 'agent.run.redis_resume.stream_missing_after_wait', trace, {
        redis_stream_key: key,
        redis_owner_key: oKey,
        resume_from: startIndex,
        owner_present: Boolean(owner),
        orphan_confirmed: orphanConfirmed,
        expired,
        orphan_probes: orphanProbes,
        attach_wait_ms: Date.now() - startedAt,
        attach_grace_ms: RESUME_ATTACH_GRACE_MS,
        error_code: 'stream_unresumable',
      })
      await emit(
        runStoreErrorFrame('stream_unresumable', 'Agent run stream is no longer available', trace, {
          reason: expired
            ? 'stream_expired'
            : orphanConfirmed
              ? 'stream_never_registered'
              : 'stream_missing_after_wait',
          redis_stream_key: key,
          redis_owner_key: oKey,
          resume_from: startIndex,
          owner_present: Boolean(owner),
          attach_wait_ms: Date.now() - startedAt,
          attach_grace_ms: RESUME_ATTACH_GRACE_MS,
        }),
      )
      await emit(`data: ${JSON.stringify({ type: STREAM_DONE_NEEDLE })}\n\n`)
      close('stream_missing_after_wait', { error_code: 'stream_unresumable' })

      return
    }
    await sleep(RESUME_ATTACH_RETRY_MS)
  }
  let skipped = 0

  while (!state.closed) {
    const after = state.lastId === '0' ? '-' : `(${state.lastId}`
    const rows = await withRedis((c) => c.xrange(key, after, '+', 'COUNT', replayBatchSize))

    if (!rows) throw new Error('Could not read the saved agent stream')
    const entries = parseEntries(rows)

    if (entries.length !== rows.length)
      throw new Error('The saved stream contains an invalid frame')
    for (const entry of entries) {
      if (state.closed || !(await verifyReplayEntry(ctx, entry))) return
      if (skipped < startIndex) skipped++
      else await emit(entry.frame)
      state.lastId = entry.id
    }
    if (rows.length < replayBatchSize) return
  }
}

// 2. Tail new entries via blocking XREAD until done or owner abandons.
// Run XREAD directly on the ioredis client rather than through withRedis:
// the BLOCK timeout (TAIL_BLOCK_MS) is the intended wait budget, and
// wrapping it in the 500 ms withRedis timeout would cut every block short
// and spin the loop at 10x the intended cadence.
export async function tailAgentRunStream(ctx: StreamResumeContext): Promise<void> {
  // A blocking XREAD parks the whole ioredis connection for TAIL_BLOCK_MS;
  // on the shared client every concurrent withRedis() op queues behind it and
  // trips the 500ms op timeout, so each tail gets its own connection. An
  // idle BLOCK receives nothing by design, so the socket timeout is off here.
  const client = getRedis().duplicate({ socketTimeout: undefined })

  client.on('error', () => {
    // Surfaced per-XREAD by the catch below; an unhandled 'error' event kills the process.
  })
  try {
    await tailLoop(client, ctx)
  } finally {
    client.disconnect()
  }
}

async function tailLoop(
  client: ReturnType<typeof getRedis>,
  ctx: StreamResumeContext,
): Promise<void> {
  const { key, oKey, startIndex, trace, state, emit, close } = ctx

  while (!state.closed) {
    let result: unknown

    try {
      result = await client.xread(
        'COUNT',
        replayBatchSize,
        'BLOCK',
        TAIL_BLOCK_MS,
        'STREAMS',
        key,
        state.lastId,
      )
    } catch (err) {
      traceRunStoreError('agent.run.redis_tail_xread_failed', err, trace, {
        redis_stream_key: key,
        redis_owner_key: oKey,
        last_redis_id: state.lastId,
        resume_from: startIndex,
        emitted_frames: state.emittedFrames,
        emitted_bytes: state.emittedBytes,
      })
      if (!state.closed) {
        await emit(
          runStoreErrorFrame('stream_unresumable', 'Agent run stream tail failed', trace, {
            reason: 'redis_tail_xread_failed',
            redis_stream_key: key,
            redis_owner_key: oKey,
            last_redis_id: state.lastId,
            resume_from: startIndex,
            emitted_frames: state.emittedFrames,
            emitted_bytes: state.emittedBytes,
            ...errorTelemetryProperties(err),
          }),
        )
        await emit(`data: ${JSON.stringify({ type: STREAM_DONE_NEEDLE })}\n\n`)
        close('xread_failed', { error_code: 'stream_unresumable' })
      }
      break
    }
    if (state.closed) break
    if (Array.isArray(result) && result.length > 0) {
      for (const [, raw] of result as [string, unknown][]) {
        for (const e of parseEntries(raw)) {
          if (state.closed || !(await verifyReplayEntry(ctx, e))) return
          await emit(e.frame)
          state.lastId = e.id
        }
      }
    } else {
      // XREAD timeout — verify the owner is still alive. If the lease has
      // been gone for longer than its TTL window, surface a clean error so
      // the client stops waiting.
      const currentOwner = await withRedis((c) => c.get(oKey))

      if (currentOwner) {
        state.ownerSeenAt = Date.now()
        traceRunStoreEvent('info', 'agent.run.redis_resume.owner_seen', trace, {
          redis_owner_key: oKey,
          owner_replica_id: currentOwner,
          last_redis_id: state.lastId,
          emitted_frames: state.emittedFrames,
        })
        continue
      }
      if (state.ownerSeenAt && Date.now() - state.ownerSeenAt < (OWNER_TTL_SEC + 5) * 1000) {
        // Brief gap — keep waiting in case of a Sentinel failover.
        traceRunStoreEvent('warn', 'agent.run.redis_resume.owner_gap_waiting', trace, {
          redis_owner_key: oKey,
          owner_last_seen_ms_ago: Date.now() - state.ownerSeenAt,
          owner_ttl_sec: OWNER_TTL_SEC,
          last_redis_id: state.lastId,
          emitted_frames: state.emittedFrames,
        })
        continue
      }
      traceRunStoreEvent('error', 'agent.run.redis_resume.owner_abandoned', trace, {
        redis_stream_key: key,
        redis_owner_key: oKey,
        resume_from: startIndex,
        emitted_frames: state.emittedFrames,
        emitted_bytes: state.emittedBytes,
        last_redis_id: state.lastId,
        owner_seen_at: state.ownerSeenAt ? new Date(state.ownerSeenAt).toISOString() : null,
        owner_last_seen_ms_ago: state.ownerSeenAt ? Date.now() - state.ownerSeenAt : null,
        owner_ttl_sec: OWNER_TTL_SEC,
        error_code: 'stream_unresumable',
      })
      await emit(
        runStoreErrorFrame('stream_unresumable', 'Agent run owner is no longer active', trace, {
          reason: 'owner_abandoned',
          redis_stream_key: key,
          redis_owner_key: oKey,
          resume_from: startIndex,
          emitted_frames: state.emittedFrames,
          emitted_bytes: state.emittedBytes,
          last_redis_id: state.lastId,
          owner_seen_at: state.ownerSeenAt ? new Date(state.ownerSeenAt).toISOString() : null,
          owner_last_seen_ms_ago: state.ownerSeenAt ? Date.now() - state.ownerSeenAt : null,
          owner_ttl_sec: OWNER_TTL_SEC,
        }),
      )
      await emit(`data: ${JSON.stringify({ type: STREAM_DONE_NEEDLE })}\n\n`)
      close('owner_abandoned', { error_code: 'stream_unresumable' })
    }
  }
}
