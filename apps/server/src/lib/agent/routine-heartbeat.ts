import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { fileTransferGroups } from '@/models'

import { getConversationBySessionId } from './db'
import { consumeSignals } from './proactive-signals'
import { proactiveWatches } from './proactive-watches'
import { activeRunForSession, agentRuns } from './run-admission'
import {
  decideReport,
  isProactiveRoutine,
  localClock,
  nextProactiveState,
  proactiveDedupeKey,
} from './proactive'
import { advanceRoutineLoop } from './routine-loop'
import { requestAgentRunCancellation } from './run-store'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { SESSION_ROUTINE_TYPES } from './trigger-db-types'
import { writeTrigger } from './trigger-history'
import { checkRoutineFile } from './workspace-goal-evidence'
import { goalsRunBy, workspaceGoals } from './workspace-goals'

import type { ProactiveReport } from './proactive'
import type { AgentTrigger } from './trigger-db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type HeartbeatScope = { teamId: string; sessionId: string; ownerId: string }

function heartbeatBinding(scope: HeartbeatScope, streamId: string) {
  return {
    teamId: scope.teamId,
    userId: scope.ownerId,
    $or: [
      { targetSessionId: scope.sessionId, groupRoutineExecutor: { $exists: false } },
      { 'heartbeatRun.sessionId': scope.sessionId },
    ],
    triggerType: { $in: [...SESSION_ROUTINE_TYPES] },
    'heartbeatRun.streamId': streamId,
  }
}

/** Coalesce missed opportunities into the latest scheduled occurrence. */
export function heartbeatWindow(due: Date, now: Date, intervalSeconds: number) {
  const interval = intervalSeconds * 1000
  const scheduledFor = new Date(now.getTime() - ((now.getTime() - due.getTime()) % interval))
  return { scheduledFor, nextAt: new Date(scheduledFor.getTime() + interval) }
}

/** The verified run of the current turn in the caller's own conversation. */
async function activeTurn(ctx: PreviewToolContext) {
  const scope = { ownerId: ctx.userId, teamId: ctx.teamId, sessionId: ctx.sessionId }
  const conversation = await getConversationBySessionId(ctx.sessionId)
  const context = conversation?.claudeCodePreviewContext
  if (
    !ctx.turnKey ||
    context?.activeTurnKey !== ctx.turnKey ||
    conversation?.teamId !== ctx.teamId ||
    conversation.userId !== ctx.userId ||
    !(await getTeamMembership(ctx.userId, ctx.teamId))
  )
    throw notHeartbeat()
  const run = await activeRunForSession(ctx.userId, ctx.sessionId)
  if (!run || run.actorUserId !== scope.ownerId || run.streamId !== context.activeTurnStreamId)
    throw notHeartbeat()
  return { scope, streamId: run.streamId }
}

async function activeRoutine(ctx: PreviewToolContext) {
  const { scope, streamId } = await activeTurn(ctx)
  return heartbeatBinding(scope, streamId)
}

export async function markRoutineNoUpdate(ctx: PreviewToolContext) {
  const updated = await agentTriggers().updateOne(await activeRoutine(ctx), {
    $set: { 'heartbeatRun.noUpdate': true },
  })
  if (!updated.matchedCount) throw notHeartbeat()
  return { recorded: true }
}

/**
 * The proactive gate: decide whether this proactive check, or a turn of a Goal
 * the Bot started itself, may speak. The decision and the Bot's proactive state
 * are written together, fenced on the state that was read.
 */
export async function reportProactive(ctx: PreviewToolContext, report: ProactiveReport) {
  const { scope, streamId } = await activeTurn(ctx).catch(() => {
    throw notProactive()
  })
  const goal = await workspaceGoals().findOne(
    { ...goalsRunBy(scope), state: 'active', startedBy: 'bot', 'inFlight.streamId': streamId },
    { projection: { _id: 1 } },
  )
  for (let attempt = 0; attempt < 3; attempt++) {
    const trigger = await agentTriggers().findOne({
      teamId: scope.teamId,
      userId: scope.ownerId,
      targetSessionId: scope.sessionId,
      dedupeKey: proactiveDedupeKey(scope.sessionId),
    })
    const check = trigger?.heartbeatRun?.streamId === streamId ? trigger.heartbeatRun : undefined
    if (!trigger?.proactive || (!check && !goal)) throw notProactive()
    const now = new Date()
    const clock = localClock(now, trigger.timeZone)
    const decision = decideReport(trigger.proactive, report, now, clock, check?.manual)
    const deliver = decision.action === 'deliver'
    const updated = await agentTriggers().updateOne(
      {
        _id: trigger._id,
        proactive: trigger.proactive,
        ...(check ? { 'heartbeatRun.streamId': streamId } : {}),
      },
      {
        $set: {
          proactive: nextProactiveState(trigger.proactive, decision, report, now, clock),
          ...(check && deliver ? { 'heartbeatRun.reportAccepted': true } : {}),
        },
      },
    )
    if (!updated.matchedCount) continue
    if (goal && deliver)
      await workspaceGoals().updateOne(
        { _id: goal._id, 'inFlight.streamId': streamId },
        { $set: { 'inFlight.reportAccepted': true } },
      )
    const finish = check
      ? 'Call routine_no_update and finish with HEARTBEAT_OK.'
      : 'Record the Goal with report_goal; this turn stays out of the chat.'
    return deliver
      ? { deliver: true, reason: decision.reason }
      : {
          deliver: false,
          reason: decision.reason,
          next: `${decision.action === 'queue' ? 'Kept for the digest.' : 'Not delivered.'} ${finish}`,
        }
  }
  throw new AppError(409, 'proactive_report_conflict', 'The proactive state changed; retry once')
}

/**
 * Whether a turn must stay out of the chat: true for a proactive check or a
 * Bot-started Goal turn without an accepted report (a check that started a
 * Goal or created a watch counts as reported), false once it may speak, null for any other turn.
 */
export async function proactiveTurnHidden(scope: HeartbeatScope, streamId: string) {
  const check = await agentTriggers().findOne(
    {
      teamId: scope.teamId,
      userId: scope.ownerId,
      targetSessionId: scope.sessionId,
      dedupeKey: proactiveDedupeKey(scope.sessionId),
      'heartbeatRun.streamId': streamId,
    },
    { projection: { heartbeatRun: 1 } },
  )
  if (check?.heartbeatRun)
    return (
      !check.heartbeatRun.reportAccepted &&
      !(await workspaceGoals().findOne(
        { ...scope, startedBy: 'bot', sourceTurnIds: streamId },
        { projection: { _id: 1 } },
      )) &&
      !(await proactiveWatches().findOne(
        { botSessionId: scope.sessionId, streamId },
        { projection: { _id: 1 } },
      ))
    )
  const goal = await workspaceGoals().findOne(
    { ...goalsRunBy(scope), startedBy: 'bot', 'inFlight.streamId': streamId },
    { projection: { inFlight: 1 } },
  )
  return goal ? !goal.inFlight?.reportAccepted : null
}

export async function observeRoutineLoop(ctx: PreviewToolContext, reading: number) {
  const binding = { ...(await activeRoutine(ctx)), triggerType: 'loop' as const }
  const updated = await agentTriggers().updateOne(
    {
      $and: [
        binding,
        {
          $or: [
            { 'heartbeatRun.reading': { $exists: false } },
            { 'heartbeatRun.reading': reading },
          ],
        },
      ],
    },
    { $set: { 'heartbeatRun.reading': reading } },
  )
  if (!updated.matchedCount)
    throw new AppError(
      409,
      'routine_observation_conflict',
      'Record one reading per active Loop run',
    )
  return { recorded: true }
}

export async function activeLoopFileStream(scope: HeartbeatScope, producerStreamId: string) {
  const local = agentRuns.get(`${scope.ownerId}:${producerStreamId}`)
  const streamId = local?.heartbeatStreamId ?? producerStreamId
  const loop = await agentTriggers().findOne(
    {
      ...heartbeatBinding(scope, streamId),
      triggerType: 'loop',
      'heartbeatRun.dispatchedAt': { $exists: true },
      'loopSchedule.until': { $exists: true },
    },
    { projection: { _id: 1 } },
  )
  return loop ? streamId : undefined
}

export async function cancelRoutineRun(trigger: AgentTrigger) {
  const streamId = trigger.heartbeatRun?.streamId
  if (!(trigger.triggerType === 'loop' || trigger.groupRoutineExecutor) || !streamId) return
  const sessionId = trigger.heartbeatRun?.sessionId ?? trigger.targetSessionId
  const local = [...agentRuns.values()].find(
    (run) =>
      !run.done &&
      run.userId === trigger.userId &&
      run.sessionId === sessionId &&
      run.heartbeatStreamId === streamId,
  )
  if (local) local.abortController.abort()
  else await requestAgentRunCancellation(trigger.userId, streamId)
}

export async function heartbeatMayBeQuiet(scope: HeartbeatScope, streamId: string, text: string) {
  const row = await agentTriggers().findOne(heartbeatBinding(scope, streamId), {
    projection: { heartbeatRun: 1, dedupeKey: 1 },
  })
  // A proactive check stays invisible unless the server accepted a report or it started a Goal.
  if (row?.heartbeatRun && isProactiveRoutine(row) && (await proactiveTurnHidden(scope, streamId)))
    return true
  if (
    !row?.heartbeatRun ||
    (text.trim() !== 'HEARTBEAT_OK' && !(row.heartbeatRun.noUpdate && !text.trim()))
  )
    return false
  const artifact = await fileTransferGroups().findOne(
    {
      teamId: new ObjectId(scope.teamId),
      sessionId: scope.sessionId,
      userId: scope.ownerId,
      direction: 'download',
      createdAt: { $gte: row.heartbeatRun.startedAt },
    },
    { projection: { _id: 1 } },
  )
  return !artifact
}

export async function settleRoutine(
  scope: HeartbeatScope,
  streamId: string,
  outcome: 'quiet' | 'reported' | 'failed',
  text = '',
) {
  const binding = heartbeatBinding(scope, streamId)
  const triggers = agentTriggers()
  const settledAt = new Date()
  const settled = {
    heartbeatOutcome: outcome,
    ...(outcome !== 'failed' ? { lastRunAt: settledAt } : {}),
  }
  for (;;) {
    const trigger = await triggers.findOne(binding)
    if (!trigger?.heartbeatRun) return
    if (trigger.triggerType !== 'loop' || !trigger.loopSchedule) {
      if (outcome !== 'failed' && trigger.heartbeatRun.signalIds?.length)
        await consumeSignals(trigger.heartbeatRun.signalIds, streamId)
      await triggers.updateOne(binding, {
        $set: {
          heartbeatOutcome: outcome,
          ...(outcome !== 'failed' ? { lastRunAt: settledAt } : {}),
        },
        $unset: { heartbeatRun: '' },
        ...(outcome !== 'failed' ? { $inc: { heartbeatCount: 1 } } : {}),
      })
      return
    }
    const { heartbeatRun: run, loopSchedule } = trigger
    const revision = trigger.configRevision ?? 0
    const current = run.configRevision === undefined || run.configRevision === revision
    const condition =
      current && outcome !== 'failed' && run.dispatchedAt && loopSchedule.until
        ? await checkRoutineFile(
            {
              teamId: scope.teamId,
              sessionId: scope.sessionId,
              actorId: scope.ownerId,
              startedAt: run.dispatchedAt,
            },
            streamId,
            loopSchedule.until,
          )
        : undefined
    const answer = text.trim()
    const result =
      !current || outcome === 'failed'
        ? undefined
        : run.reading !== undefined
          ? { reading: run.reading }
          : answer && answer !== 'HEARTBEAT_OK'
            ? { answer }
            : undefined
    const { progress, pacing, nextAt } = advanceRoutineLoop({
      schedule: loopSchedule,
      previous: trigger.loopPacing,
      progress: trigger.loopProgress,
      dispatched: !!run.dispatchedAt,
      condition: current ? condition : trigger.loopProgress?.condition,
      result,
      settledAt,
    })
    if (!current && trigger.loopProgress?.reason) progress.reason = trigger.loopProgress.reason
    const applied = await writeTrigger(
      {
        before: trigger,
        after: progress.reason ? { ...trigger, enabled: false } : trigger,
        by: { actorId: 'system', via: 'routine_complete' },
        reason: progress.reason,
      },
      async (session) => (await triggers.updateOne(
        { ...binding, ...triggerConfigRevisionFilter(revision) },
        {
          $set: {
            ...settled,
            ...(current ? { heartbeatNextAt: nextAt } : {}),
            loopProgress: progress,
            ...(current && pacing ? { loopPacing: pacing } : {}),
            ...(progress.reason ? { enabled: false } : {}),
          },
          $unset: { heartbeatRun: '', ...(progress.reason ? { heartbeatRequested: '' } : {}) },
          $inc: {
            ...(outcome !== 'failed' ? { heartbeatCount: 1 } : {}),
            ...(progress.reason ? { configRevision: 1 } : {}),
          },
        },
        { session },
      )).matchedCount > 0,
    )
    if (applied) return
  }
}

export async function reconcileLostHeartbeat(trigger: AgentTrigger) {
  const run = trigger.heartbeatRun
  if (!run) return
  const binding = { _id: trigger._id, 'heartbeatRun.streamId': run.streamId }
  if (!run.dispatchedAt) {
    // The pre-prompt fence can no longer succeed against this abandoned claim.
    await agentTriggers().updateOne(
      {
        ...binding,
        ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
        'heartbeatRun.dispatchedAt': { $exists: false },
      },
      {
        ...(run.configRevision !== undefined && run.configRevision !== (trigger.configRevision ?? 0)
          ? {}
          : run.manual
            ? { $set: { heartbeatRequested: true } }
            : { $min: { heartbeatNextAt: run.scheduledFor } }),
        $unset: { heartbeatRun: '' },
      },
    )
    return
  }
  const error = 'The last Routine outcome is unknown. Inspect the Task before resuming.'
  const changed = {
    enabled: false,
    heartbeatOutcome: 'unknown',
    executionAuthorizationError: error,
  } as const
  await writeTrigger(
    {
      before: trigger,
      after: { ...trigger, ...changed },
      by: { actorId: 'system', via: 'failed_runs' },
      reason: error,
    },
    async (session) =>
      (
        await agentTriggers().updateOne(
          binding,
          {
            $set: changed,
            $unset: { heartbeatRun: '', heartbeatRequested: '' },
            $inc: { configRevision: 1 },
          },
          { session },
        )
      ).modifiedCount > 0,
  )
}

function notProactive() {
  return new AppError(403, 'not_proactive_turn', 'proactive_report requires a proactive check-in')
}

function notHeartbeat() {
  return new AppError(
    403,
    'routine_requires_run',
    'A no-update result requires the current Routine run',
  )
}
