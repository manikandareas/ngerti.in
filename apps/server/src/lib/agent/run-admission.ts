import { randomUUID } from 'node:crypto'
import { config } from '@/config'
import { assertConversationRuntimeAvailable } from '@/lib/claude-code-preview/runtime-portability-store'
import { AppError } from '@/lib/errors'
import { redisEnabled, withRedis } from '@/lib/redis'
import { activeRunReservationKey } from './run-store/shared'
import { reserveActiveAgentRunForSession } from './run-store'
import { codeQueueBlocked } from './code-queue-store'
import { sessionReleased } from './session-released'

import {
  hasActiveAgentRunForSession,
  agentRunSessionReservationKey,
  agentRunSessionReservations,
} from './run-activity'

/** A claimed queue item can be in transit before there is a stream to stop. */
export async function hasRunReservation(userId: string, sessionId: string) {
  if (agentRunSessionReservations.has(agentRunSessionReservationKey(userId, sessionId))) return true

  return (
    redisEnabled() &&
    (await withRedis((client) => client.exists(activeRunReservationKey(userId, sessionId)))) === 1
  )
}

export async function claimAgentRunForSession(
  userId: string,
  sessionId: string,
  runtimeOperation = false,
): Promise<(() => void) | null> {
  // Redis is what keeps two backend replicas from moving or deleting the same
  // conversation at once. Development runs a single replica — and the local dev
  // stack has no Redis at all — so the in-process reservation below is already
  // the whole coordination there. This used to also require the provisioner's
  // kubectl flag, which decides how runtimes are reconciled and says nothing
  // about replica count: with the default local stack that left every move and
  // deletion refused with a 503 no developer could act on.
  if (runtimeOperation && !redisEnabled() && config.nodeEnv !== 'development') {
    throw new AppError(
      503,
      'runtime_coordination_unavailable',
      'Agent moves and deletion require shared run coordination. Please contact your administrator.',
    )
  }
  if (await hasActiveAgentRunForSession(userId, sessionId)) return null

  const key = agentRunSessionReservationKey(userId, sessionId)

  if (agentRunSessionReservations.has(key)) return null
  const token = randomUUID()

  agentRunSessionReservations.set(key, token)

  const releaseRemoteReservation = await reserveActiveAgentRunForSession(
    userId,
    sessionId,
    token,
  ).catch((error: unknown) => {
    if (agentRunSessionReservations.get(key) === token) agentRunSessionReservations.delete(key)
    throw error
  })

  if (!releaseRemoteReservation) {
    if (agentRunSessionReservations.get(key) === token) {
      agentRunSessionReservations.delete(key)
    }

    return null
  }

  try {
    if (!runtimeOperation && (await codeQueueBlocked(userId, sessionId))) {
      agentRunSessionReservations.delete(key)
      await releaseRemoteReservation()

      return null
    }
    if (!runtimeOperation) await assertConversationRuntimeAvailable(sessionId)
  } catch (error) {
    agentRunSessionReservations.delete(key)
    void releaseRemoteReservation()
    throw error
  }
  let released = false

  return () => {
    if (released) return
    released = true
    if (agentRunSessionReservations.get(key) === token) {
      agentRunSessionReservations.delete(key)
    }
    // Only once the reservation is gone can the next turn claim the session.
    void releaseRemoteReservation().then(() => {
      sessionReleased(userId, sessionId)
    })
  }
}

export {
  agentRuns,
  getLocalActiveAgentRun,
  runChannels,
  activeRunForSession,
  hasActiveAgentRunForSession,
} from './run-activity'
