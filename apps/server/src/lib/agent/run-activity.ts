import { redisEnabled } from '@/lib/redis'
import { getActiveAgentRunForSession } from './run-store/abandoned'
import { readRunChannels } from './run-store/run-channels'
import type { AgentRun } from '@/routes/agent/types'

export const agentRuns = new Map<string, AgentRun>()
export const agentRunSessionReservations = new Map<string, string>()

export function agentRunSessionReservationKey(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`
}

export function getLocalActiveAgentRun(
  userId: string,
  sessionId: string,
  { claimsOnly = false } = {},
): {
  streamId: string
  startedAt: string
  actorUserId: string
  channelIds: string[]
  deferredHeartbeat?: boolean
} | null {
  let latest: AgentRun | null = null

  // eslint-disable-next-line sonarjs/no-empty-collection -- shared map is populated by registerAgentRun in run-registry
  for (const run of agentRuns.values()) {
    if (claimsOnly && run.runtimeOwned) continue
    if (run.userId === userId && run.sessionId === sessionId && !run.done) {
      if (!latest || run.createdAt > latest.createdAt) latest = run
    }
  }

  return latest
    ? {
        streamId: latest.streamId,
        startedAt: new Date(latest.createdAt).toISOString(),
        actorUserId: latest.trace?.userId ?? latest.userId,
        channelIds: latest.channelIds ?? [],
        ...(latest.deferredHeartbeat ? { deferredHeartbeat: true } : {}),
      }
    : null
}

/**
 * The channels the session's running turn answers. A post steered in on another
 * replica is only in the shared store, so that is read whenever there is one.
 */
export async function runChannels(run: {
  userId: string
  sessionId: string
  streamId: string
}): Promise<string[]> {
  if (!redisEnabled()) return getLocalActiveAgentRun(run.userId, run.sessionId)?.channelIds ?? []

  return readRunChannels(run.userId, run.streamId)
}

/**
 * The backend turn holding this session's claim. A turn the runtime started on
 * its own holds none: the runtime's status says whether it can take a message.
 */
export async function activeRunForSession(userId: string, sessionId: string) {
  const local = getLocalActiveAgentRun(userId, sessionId, { claimsOnly: true })

  if (local) return local
  const shared = await getActiveAgentRunForSession(userId, sessionId)

  return shared?.runtimeOwned ? null : shared
}

export async function hasActiveAgentRunForSession(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  return (await activeRunForSession(userId, sessionId)) !== null
}
