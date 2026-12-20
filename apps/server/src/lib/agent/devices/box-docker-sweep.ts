// Cloud computers (box-docker) run only while used. Each minute: a running one nobody used
// for IDLE_STOP_MS, and none of whose agents is mid-turn, is stopped (its volume stays); a
// stopped one a Routine is about to run on is started, so the Routine does not wait for it.
// Every replica sweeps: stopping a stopped container or starting a running one changes nothing.

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers, liveTriggerShapeFilter } from '@/lib/agent/trigger-db'
import { createDockerProxyClient } from '@/lib/agent/sandboxes/docker-client'
import { parseUtcCron } from '@/lib/cron'
import { logError, logEvent } from '@/lib/observability'

import { CLOUD_COMPUTER_LABEL, dockerBoxesAvailable, reconcileDockerStarts } from './box-docker'
import { boxBusy, boxUsedAt } from './box-free-sweep'
import { healBox, pauseBox } from './box-instabox'
import { parseLocalRuntimeId } from './local-runtime/address'
import { isDevicePresent } from './presence'
import { getAgentDevice } from './store'

const SWEEP_MS = 60_000

export const IDLE_STOP_MS = 15 * 60_000
/** How long before a Routine's run its computer starts: a cold start and join take well under this. */
export const PRE_WAKE_MS = 3 * 60_000

type Ref = { teamId: string; userId: string; deviceId: string }

export type DockerSweepDeps = {
  running: () => Promise<Ref[]>
  usedAt: (userId: string, deviceId: string) => Promise<number | undefined>
  busy: (teamId: string, userId: string, deviceId: string) => Promise<boolean>
  stop: (userId: string, deviceId: string) => Promise<unknown>
  /** Computers a Routine runs on within `PRE_WAKE_MS` of now. */
  dueSoon: (nowMs: number) => Promise<{ userId: string; deviceId: string }[]>
  start: (userId: string, deviceId: string) => void
}

/** The conversations a cron Routine delivers into within `PRE_WAKE_MS`. */
async function routineTargetsDueSoon(nowMs: number): Promise<string[]> {
  const triggers = await agentTriggers()
    .find(
      { ...liveTriggerShapeFilter, triggerType: 'cron', enabled: true, targetSessionId: { $exists: true } },
      { projection: { cronExpression: 1, timeZone: 1, targetSessionId: 1 } },
    )
    .toArray()

  return triggers.flatMap(({ cronExpression, timeZone, targetSessionId }) => {
    if (!cronExpression || !targetSessionId) return []
    try {
      const next = parseUtcCron(cronExpression, new Date(nowMs), timeZone).next().getTime()

      return next - nowMs <= PRE_WAKE_MS ? [targetSessionId] : []
    } catch {
      return []
    }
  })
}

const defaultDeps: DockerSweepDeps = {
  running: async () =>
    (await createDockerProxyClient(config.userSandbox.dockerProxyUrl!).listContainers(CLOUD_COMPUTER_LABEL)).flatMap(
      ({ running, labels }) => {
        const teamId = labels['ngertiin.team_id']
        const userId = labels['ngertiin.user_id']
        const deviceId = labels['ngertiin.device_id']

        return running && teamId && userId && deviceId ? [{ teamId, userId, deviceId }] : []
      },
    ),
  usedAt: async (userId, deviceId) => {
    const used = await boxUsedAt(userId, deviceId)
    if (used !== undefined) return used
    // A host can claim its credential but fail before its first heartbeat.
    // Stop the idle container without deleting its credential or volume.
    const device = await getAgentDevice(userId, deviceId)
    return !device?.lastSeenAt ? device?.credentialIssuedAt?.getTime() : undefined
  },
  busy: boxBusy,
  stop: pauseBox,
  dueSoon: async (nowMs) => {
    const sessionIds = await routineTargetsDueSoon(nowMs)

    if (sessionIds.length === 0) return []
    const conversations = await agentConversations()
      .find({ sessionId: { $in: sessionIds } }, { projection: { runtimeId: 1 } })
      .toArray()
    const refs = conversations.flatMap(({ runtimeId }) => {
      const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

      return ref ? [ref] : []
    })
    const due = await Promise.all(
      refs.map(async (ref) =>
        (await getAgentDevice(ref.userId, ref.deviceId))?.box?.provider === 'docker' &&
        !(await isDevicePresent(ref.userId, ref.deviceId))
          ? [{ userId: ref.userId, deviceId: ref.deviceId }]
          : [],
      ),
    )

    return due.flat()
  },
  start: healBox,
}

export async function sweepDockerBoxes(nowMs = Date.now(), deps = defaultDeps): Promise<void> {
  for (const { teamId, userId, deviceId } of await deps.running()) {
    // A host that has not connected has no use recorded yet; it is left to join.
    const usedAt = await deps.usedAt(userId, deviceId)

    if (usedAt === undefined || nowMs - usedAt < IDLE_STOP_MS) continue
    if (await deps.busy(teamId, userId, deviceId)) continue
    try {
      await deps.stop(userId, deviceId)
      logEvent('info', 'agent.box.docker_idle_stopped', { team_id: teamId, device_id: deviceId })
    } catch (error) {
      logError('agent.box.docker_stop_failed', error, { team_id: teamId, device_id: deviceId })
    }
  }
  for (const { userId, deviceId } of await deps.dueSoon(nowMs)) {
    logEvent('info', 'agent.box.docker_pre_wake', { device_id: deviceId })
    deps.start(userId, deviceId)
  }
}

export function startDockerBoxSweep(): () => void {
  let running = false
  const sweep = async () => {
    if (running || !dockerBoxesAvailable()) return
    running = true
    try {
      await sweepDockerBoxes()
      await reconcileDockerStarts(Date.now())
    } catch (error) {
      logError('agent.box.docker_sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}
