import { getTeamMembership } from '@/lib/identity'
import { isCloud } from '@/lib/instance/cloud'
import { logError } from '@/lib/observability'

import { ownerKey, proactiveOwners } from './chief-store'
import { getConversationBySessionId } from './db'
import { resolveGroupRoutineBot } from './group-routine'
import { hasPendingUserMessages } from './pending-messages'
import { localClock, nextActiveSlot, withinActiveHours } from './proactive'
import { claimAgentRunForSession } from './run-admission'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { pauseTrigger } from './trigger-executor-authorization'
import { goalsRunBy, workspaceGoals } from './workspace-goals'

import type { AgentTrigger } from './trigger-db'

export async function claimHeartbeat(trigger: AgentTrigger) {
  const {
    teamId,
    userId: ownerId,
    targetSessionId,
    groupRoutineExecutor,
    _id,
    heartbeatNextAt,
  } = trigger
  const loop = trigger.triggerType === 'loop' ? trigger.loopSchedule : undefined
  const intervalSeconds =
    trigger.triggerType === 'loop' ? loop?.intervalSeconds : trigger.heartbeatIntervalSeconds

  if (!teamId || !targetSessionId || !_id || !heartbeatNextAt || !intervalSeconds) return
  const revision = triggerConfigRevisionFilter(trigger.configRevision ?? 0)
  const proactive = trigger.proactive
  const owner = proactive
    ? await proactiveOwners().findOne({ _id: ownerKey({ teamId, ownerId }) })
    : null

  if (proactive && (!owner || owner.deliveryVersion !== 2)) return
  const timeZone = owner?.timeZone ?? trigger.timeZone
  // The speculative proactive check sleeps outside active hours; a person's "run now" and an
  // `alert` signal never do.

  if (
    proactive &&
    owner &&
    trigger.heartbeatRequested !== true &&
    proactive.wake?.severity !== 'alert'
  ) {
    const now = new Date()

    if (!withinActiveHours(localClock(now, timeZone), owner.activeHours)) {
      await agentTriggers().updateOne(
        { _id, ...revision, heartbeatNextAt, heartbeatRun: { $exists: false } },
        {
          $set: {
            heartbeatNextAt: nextActiveSlot(now, intervalSeconds, owner.activeHours, timeZone),
          },
        },
      )

      return
    }
  }
  const canDispatch = async () => {
    const target = await getConversationBySessionId(targetSessionId)

    if (
      !target ||
      target.userId !== ownerId ||
      target.teamId !== teamId ||
      target.archivedAt ||
      !(await getTeamMembership(ownerId, teamId)) ||
      (proactive && (!target.avatar || target.parentSessionId))
    )
      return null
    if (groupRoutineExecutor) return resolveGroupRoutineBot(target, groupRoutineExecutor)

    return target.kind !== 'channel' ? target : null
  }
  const task = await canDispatch()

  if (!task) {
    await pauseTrigger(
      trigger,
      groupRoutineExecutor
        ? 'The Group Chat or its Routine Bot is no longer available.'
        : 'The Routine Task or its access is no longer available.',
      new Date(),
    )

    return
  }
  if (trigger.placementRevision || task.runtimeMigration) {
    const { checkRoutinePlacement } = await import('./routine-placement')

    await checkRoutinePlacement(trigger, task)
  }
  if (isCloud()) {
    const { guardCloudRoutine } = await import('@/lib/cloud-admin/routine')

    await guardCloudRoutine(trigger, task)
  }
  if (proactive && task.botOnboarding === 'pending' && !task.runtimeId) {
    if (trigger.heartbeatRequested && trigger.heartbeatWaiting !== 'setup')
      await agentTriggers().updateOne(
        { _id, heartbeatRequested: true, heartbeatRun: { $exists: false } },
        { $set: { heartbeatWaiting: 'setup' } },
      )

    return
  }
  const sessionId = task.sessionId
  const scope = { teamId, ownerId, sessionId }
  const hasHigherPriorityWork = async () => {
    if (await hasPendingUserMessages(ownerId, sessionId)) return true

    return (
      !!loop &&
      !!(await workspaceGoals().findOne(
        {
          teamId,
          state: 'active',
          $and: [
            goalsRunBy(scope),
            {
              $or: [
                { inFlight: { $exists: true } },
                { 'wake.at': { $lte: new Date() } },
                { evidenceReadyAt: { $exists: true } },
              ],
            },
          ],
        },
        { projection: { _id: 1 } },
      ))
    )
  }

  if (await hasHigherPriorityWork()) return
  const release = await claimAgentRunForSession(ownerId, sessionId).catch((error: unknown) => {
    logError('agent.heartbeat.claim_failed', error, { session_id: sessionId })

    return null
  })

  if (!release) return

  return {
    teamId,
    ownerId,
    targetSessionId,
    groupRoutineExecutor,
    _id,
    heartbeatNextAt,
    loop,
    intervalSeconds,
    revision,
    proactive,
    owner,
    timeZone,
    canDispatch,
    task,
    sessionId,
    scope,
    hasHigherPriorityWork,
    release,
  }
}
