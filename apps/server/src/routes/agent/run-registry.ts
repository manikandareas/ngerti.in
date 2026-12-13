import { agentRuns } from '@/lib/agent/run-admission'
import { addRunChannels, startAgentRunOwnership } from '@/lib/agent/run-store'
import { replayFrame } from '@/lib/agent/run-store/mirror'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logError } from '@/lib/observability'
import { AGENT_RUN_TTL_MS } from './constants'
import { traceAgentChatEvent } from './trace'
import type { AgentRun, AgentRunTrace } from './types'

export { claimAgentRunOrEnqueue } from './claim-or-enqueue'
export type { ClaimOrEnqueueResult } from './claim-or-enqueue'
export {
  agentRuns,
  claimAgentRunForSession,
  getLocalActiveAgentRun,
  hasActiveAgentRunForSession,
} from '@/lib/agent/run-admission'

export function agentRunKey(userId: string, streamId: string): string {
  return `${userId}:${streamId}`
}

/**
 * Agent runs still streaming (not yet done) on this replica. Lives here rather
 * than beside its shutdown-drain caller in run-frames: it only reads the map
 * above, and splitting it off put run-frames and run-registry in an import
 * cycle.
 */
export function listInFlightAgentRuns(): AgentRun[] {
  const runs: AgentRun[] = []

  for (const run of agentRuns.values()) if (!run.done) runs.push(run)

  return runs
}

/** Bridges whose actor is the verified human sender; other headless turns act as the session owner. */
export const HUMAN_SENDER_SOURCES = new Set(['slack.agent', 'discord.agent', 'mcp'])

export function createAgentRun(
  userId: string,
  sessionId: string,
  streamId: string,
  trace?: AgentRunTrace,
  options: {
    runtimeOwned?: boolean
    channelIds?: string[]
    channelWoken?: boolean
    heartbeat?: boolean
    proactive?: boolean
  } = {},
): AgentRun {
  const now = Date.now()
  const abortController = new AbortController()
  const channelIds = [...(options.channelIds ?? [])]

  // Every replica's readers see the channels it answers, so they show it typing.
  void addRunChannels(userId, streamId, channelIds).catch((err: unknown) => {
    logError('agent.run.channels_write_failed', err, { session_id: sessionId, stream_id: streamId })
  })

  const run: AgentRun = {
    key: agentRunKey(userId, streamId),
    streamId,
    sessionId,
    userId,
    trace,
    ...(options.runtimeOwned ? { runtimeOwned: true } : {}),
    channelIds,
    ...(options.channelWoken ? { channelWoken: true } : {}),
    ...(options.heartbeat ? { heartbeatStreamId: streamId } : {}),
    ...(options.heartbeat || options.proactive
      ? { deferredHeartbeat: { toolInputs: new Map() } }
      : {}),
    ...(options.proactive ? { proactive: true } : {}),
    frames: [],
    done: false,
    abortController,
    subscribers: new Set(),
    createdAt: now,
    lastAccessAt: now,
    lastFrameAt: now,
    releaseOwnership: () => releaseOwnership(),
  }
  const releaseOwnership = startAgentRunOwnership(userId, sessionId, streamId, {
    actorUserId: trace?.userId ?? userId,
    teamId: trace?.teamId,
    runtimeOwned: options.runtimeOwned,
    ...(options.heartbeat || options.proactive
      ? { deferredHeartbeat: () => Boolean(run.deferredHeartbeat) }
      : {}),
    onCancellationRequested: () => {
      abortController.abort()
    },
  })

  return run
}

/** Register a new run, rejecting if the process is draining for shutdown so the
 *  drainer can't miss a freshly created run. Shared by every run-creation path.
 *  Output the runtime carries on by itself still lands here and nowhere else (#3796). */
export function registerAgentRun(run: AgentRun): void {
  if (isShuttingDown() && !run.runtimeOwned) {
    // The run already allocated an ownership lease (heartbeat timer + Redis owner
    // keys) in createAgentRun. Release it before rejecting, otherwise an unregistered
    // run leaks its setInterval and lingering owner keys. Covers every call site.
    run.releaseOwnership()
    traceAgentChatEvent('error', 'agent.chat.run.register_rejected_draining', run.trace, {
      run_age_ms: Date.now() - run.createdAt,
      frame_count: run.frames.length,
      done: run.done,
    })
    throw new AppError(503, 'server_draining', 'Server is shutting down; please retry')
  }
  agentRuns.set(run.key, run)
  traceAgentChatEvent('info', 'agent.chat.run.registered', run.trace, {
    run_key: run.key,
    frame_count: run.frames.length,
    in_flight_run_count: listInFlightAgentRuns().length,
  })
}

export type AgentRunFrameSink = {
  frame: (raw: string) => void
  // Called once, after the run's terminal frame has been delivered.
  done: () => void
}

/**
 * Mirror the run's frames into a caller's sink by adding it as one more run
 * subscriber, alongside whatever SSE responses are attached. The sink contract
 * is non-throwing, but guard anyway: subscribers are poked synchronously from
 * appendAgentRunFrame, so a sink bug must never break the pump loop or the
 * other subscribers.
 */
export function attachAgentRunFrameSink(
  run: AgentRun,
  frameSink: AgentRunFrameSink,
  logEventName: string,
  logMeta: Record<string, unknown>,
): void {
  let nextFrameIndex = 0
  let sinkDone = false
  const sinkSubscriber = {
    poke: () => {
      try {
        while (nextFrameIndex < run.frames.length) {
          frameSink.frame(run.frames[nextFrameIndex++]!)
        }
        if (run.done && !sinkDone) {
          sinkDone = true
          run.subscribers.delete(sinkSubscriber)
          frameSink.done()
        }
      } catch (err) {
        logError(logEventName, err, logMeta)
      }
    },
  }

  run.subscribers.add(sinkSubscriber)
  sinkSubscriber.poke()
}

const completedReplayBudget = 32 * 1024 * 1024

function completedReplaySize(frames: string[]): number {
  // Charge up to two bytes per code unit and reserve array and string overhead.
  return frames.reduce((bytes, frame) => bytes + 2 * frame.length + 32, 0)
}

function reclaimCompletedReplay(run: AgentRun) {
  run.completedReplayBytes = null
  run.frames = []
  for (const subscriber of run.subscribers) subscriber.poke()
}

export function scheduleAgentRunCleanup(run: AgentRun) {
  if (agentRuns.get(run.key) !== run || !run.done) return
  run.completedReplayBytes = completedReplaySize(run.frames)
  if (run.completedReplayBytes > completedReplayBudget) {
    // Keep answer text and frame offsets when large tool output would evict the whole run.
    run.frames = run.frames.map((frame) => replayFrame(frame, 'tool-output-available'))
    run.completedReplayBytes = completedReplaySize(run.frames)
  }
  if (run.completedReplayBytes > completedReplayBudget) reclaimCompletedReplay(run)
  const completed = [...agentRuns.values()].filter((entry) => (entry.completedReplayBytes ?? 0) > 0)
  let retained = completed.reduce((bytes, entry) => bytes + (entry.completedReplayBytes ?? 0), 0)

  if (retained > completedReplayBudget) {
    completed.sort((first, second) => first.lastAccessAt - second.lastAccessAt)
    for (const entry of completed) {
      retained -= entry.completedReplayBytes ?? 0
      reclaimCompletedReplay(entry)
      if (retained <= completedReplayBudget) break
    }
  }
  run.lastRuntimeSnapshot = undefined
  run.lastRuntimeCommands = undefined

  if (run.cleanupTimer) clearTimeout(run.cleanupTimer)
  const { key } = run
  const timer = setTimeout(() => {
    const current = agentRuns.get(key)

    if (current?.done && current.cleanupTimer === timer) {
      reclaimCompletedReplay(current)
      agentRuns.delete(key)
    }
  }, AGENT_RUN_TTL_MS).unref()

  run.cleanupTimer = timer
}

export { admitChannelTurn, awaitQueuedTurn } from './run-admission-queue'
export type { QueuedTurnResult, ChannelTurnResult } from './run-admission-queue'
