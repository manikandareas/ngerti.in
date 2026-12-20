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
async function routineTargetsDueSoon(nowMs: number) {
  const triggers = await agentTriggers()
    .find(
      {
        ...liveTriggerShapeFilter,
        triggerType: 'cron',
        enabled: true,
        targetSessionId: { $exists: true },
      },
      {
        projection: {
          cronExpression: 1,
          timeZone: 1,
          targetSessionId: 1,
          teamId: 1,
          userId: 1,
          placementRevision: 1,
          projectBinding: 1,
        },
      },
    )
    .toArray()

  return triggers.flatMap((trigger) => {
    const { cronExpression, timeZone, targetSessionId } = trigger

    if (!cronExpression || !targetSessionId) return []
    try {
      const next = parseUtcCron(cronExpression, new Date(nowMs), timeZone).next().getTime()

      return next - nowMs <= PRE_WAKE_MS ? [trigger] : []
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
    const scheduled = await routineTargetsDueSoon(nowMs)
    const sessionIds = scheduled.flatMap((trigger) => trigger.targetSessionId ?? [])

    if (sessionIds.length === 0) return []
    const conversations = await agentConversations()
      .find(
        { sessionId: { $in: sessionIds } },
        {
          projection: {
            runtimeId: 1,
            sessionId: 1,
            teamId: 1,
            userId: 1,
            runtimeBinding: 1,
            runtimeOperation: 1,
            runtimeMigration: 1,
            archivedAt: 1,
            parentSessionId: 1,
            providerConnectionId: 1,
            projectBot: 1,
            chiefPrivate: 1,
            workspace: 1,
            initialSessionConfig: 1,
            'claudeCodePreview.sessionConfig': 1,
            'claudeCodePreview.runtimeDefaults': 1,
          },
        },
      )
      .toArray()
    const { routinePlacement } = await import('../routine-placement')
    const { authorizeWake } = await import('@/lib/claude-code-preview/runtime-binding')
    const due = await Promise.all(
      conversations.map(async (task) => {
        const ref = task.runtimeId && parseLocalRuntimeId(task.runtimeId)

        if (
          !ref ||
          (await getAgentDevice(ref.userId, ref.deviceId))?.box?.provider !== 'docker' ||
          (await isDevicePresent(ref.userId, ref.deviceId))
        )
          return []
        try {
          const revision = await routinePlacement(task)
          const { binding } = await authorizeWake(task, task.userId)
          const eligible = scheduled.some(
            (t) =>
              t.targetSessionId === task.sessionId &&
              t.teamId === task.teamId &&
              t.userId === task.userId &&
              (t.placementRevision ? t.placementRevision === revision : !task.runtimeMigration || !!t.projectBinding) &&
              (!t.projectBinding ||
                (t.projectBinding.runtimeId === task.runtimeId &&
                  t.projectBinding.workspaceId === task.workspace?.workspaceId &&
                  (!t.projectBinding.runtimeBinding ||
                    t.projectBinding.runtimeBinding === binding))),
          )

          return eligible ? [{ userId: ref.userId, deviceId: ref.deviceId }] : []
        } catch {
          // A speculative wake is optional. The occurrence itself reports the exact repair.
          return []
        }
      }),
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
