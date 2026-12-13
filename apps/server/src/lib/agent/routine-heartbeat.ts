import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { fileTransferGroups } from '@/models'

import { isProactiveRoutine } from './proactive'
import { recordFinding } from './proactive-reports'
import { consumeSignals, rearmSignals } from './proactive-signals'
import { occurrenceId, proactiveDeliveries, proactiveReports } from './proactive-store'
import { advanceRoutineLoop } from './routine-loop'
import { agentRuns } from './run-admission'
import { requestAgentRunCancellation } from './run-store'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { SESSION_ROUTINE_TYPES } from './trigger-db-types'
import { writeTrigger } from './trigger-history'
import { verifiedTurn } from './verified-turn'
import { checkRoutineFile } from './workspace-goal-evidence'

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

  if (!ctx.turnKey) throw notHeartbeat()
  const turn = await verifiedTurn(scope, ctx.streamId, ctx.userId, ctx.turnKey)

  if (!turn) throw notHeartbeat()

  return { scope, streamId: turn.sourceStreamId, kind: turn.kind }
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

export async function reportProactive(ctx: PreviewToolContext, report: ProactiveReport) {
  const { scope, streamId, kind } = await activeTurn(ctx).catch(() => {
    throw notProactive()
  })

  if (kind !== 'proactive') throw notProactive()

  return recordFinding(scope, streamId, report)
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

  if (row?.heartbeatRun && isProactiveRoutine(row)) return true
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
    if (isProactiveRoutine(trigger)) {
      await withTransaction(async (session) => {
        const filter = { ...binding, _id: trigger._id }
        const current = await triggers.findOne(filter, { session })
        const run = current?.heartbeatRun

        if (!run) return
        const result =
          run.reportFailed || outcome === 'failed'
            ? 'failed'
            : run.reportRecorded
              ? 'reported'
              : outcome
        const checkId =
          run.occurrence ??
          occurrenceId(
            trigger._id.toHexString(),
            run.manual ? streamId : run.scheduledFor.getTime(),
          )
        const reports =
          result === 'reported'
            ? await proactiveReports()
                .find(
                  {
                    teamId: scope.teamId,
                    ownerId: scope.ownerId,
                    sourceBotId: scope.sessionId,
                    checkId,
                    kind: 'finding',
                    status: { $in: ['pending', 'claimed', 'delivered'] },
                  },
                  { session, projection: { status: 1, deliveryId: 1 } },
                )
                .toArray()
            : []
        const delivered = reports.filter((row) => row.status === 'delivered')
        const destination = delivered.length
          ? await proactiveDeliveries().findOne(
              {
                teamId: scope.teamId,
                ownerId: scope.ownerId,
                state: 'persisted',
                _id: delivered[0]!.deliveryId,
              },
              { session, projection: { dmChannelId: 1 } },
            )
          : null
        const removed = await triggers.updateOne(
          filter,
          {
            $set: {
              heartbeatOutcome: result,
              lastCheckId: checkId,
              lastCheckFindings: reports.length,
              lastCheckDelivered: delivered.length,
              ...(destination ? { lastCheckChannel: destination.dmChannelId } : {}),
              ...(result !== 'failed' ? { lastRunAt: settledAt } : {}),
            },
            $unset: { heartbeatRun: '', ...(!destination ? { lastCheckChannel: '' } : {}) },
            ...(result !== 'failed' ? { $inc: { heartbeatCount: 1 } } : {}),
          },
          { session },
        )

        if (removed.matchedCount && result !== 'failed' && run.signalIds?.length)
          await consumeSignals(run.signalIds, streamId, scope, session)
      })
      await rearmSignals(scope.teamId, scope.ownerId, scope.sessionId)

      return
    }
    if (trigger.triggerType !== 'loop' || !trigger.loopSchedule) {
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
      async (session) =>
        (
          await triggers.updateOne(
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
          )
        ).matchedCount > 0,
    )

    if (applied) return
  }
}

export async function reconcileLostHeartbeat(trigger: AgentTrigger) {
  const run = trigger.heartbeatRun

  if (!run || !trigger._id) return
  const binding = { _id: trigger._id, 'heartbeatRun.streamId': run.streamId }

  if (isProactiveRoutine(trigger)) {
    const retryAt = new Date(Date.now() + 60_000)
    const occurrence =
      run.occurrence ??
      occurrenceId(
        trigger._id.toHexString(),
        run.manual ? run.streamId : run.scheduledFor.getTime(),
      )
    const { proactiveDrafts } = await import('./proactive-drafts')

    await withTransaction(async (session) => {
      const unfinished = await proactiveDrafts().updateMany(
        {
          streamId: run.streamId,
          teamId: trigger.teamId,
          ownerId: trigger.userId,
          sessionId: trigger.targetSessionId,
          state: 'executing',
        },
        { $set: { state: 'uncertain' } },
        { session },
      )

      if (unfinished.matchedCount)
        await agentTriggers().updateOne(binding, { $set: { draftReview: true } }, { session })
    })
    // A committed check does not need another model turn to close its receipt.
    if (
      run.manual &&
      run.reportRecorded &&
      !run.reportFailed &&
      trigger.targetSessionId &&
      trigger.teamId &&
      (await proactiveReports().findOne({
        teamId: trigger.teamId,
        ownerId: trigger.userId,
        sourceBotId: trigger.targetSessionId,
        checkId: occurrence,
        status: 'delivered',
      }))
    ) {
      await settleRoutine(
        { teamId: trigger.teamId, ownerId: trigger.userId, sessionId: trigger.targetSessionId },
        run.streamId,
        'reported',
      )

      return
    }

    await agentTriggers().updateOne(binding, {
      $unset: { heartbeatRun: '' },
      $set: {
        heartbeatOccurrence: occurrence,
        ...(run.manual ? { heartbeatRequested: true } : {}),
        ...(run.dispatchedAt
          ? { heartbeatWaiting: 'recovery' as const, heartbeatDeferredUntil: retryAt }
          : {}),
        ...(run.dispatchedAt ? { heartbeatOutcome: 'failed' as const } : {}),
        ...(run.wake ? { 'proactive.wake.at': run.wake.at } : {}),
      },
      $min: {
        heartbeatNextAt: run.dispatchedAt ? retryAt : run.scheduledFor,
        ...(run.wake ? { 'proactive.wake.severity': run.wake.severity } : {}),
      },
    })

    return
  }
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
