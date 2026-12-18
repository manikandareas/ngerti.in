import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { fileTransferGroups } from '@/models'

import { heartbeatBinding } from './heartbeat-context'
import { settleRoutine } from './heartbeat-settlement'
import { isProactiveRoutine } from './proactive'
import { recordFinding } from './proactive-reports'
import { occurrenceId, proactiveReports } from './proactive-store'
import { agentRuns } from './run-admission'
import { requestAgentRunCancellation } from './run-store'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { writeTrigger } from './trigger-history'
import { verifiedTurn } from './verified-turn'

import type { HeartbeatScope } from './heartbeat-context'
import type { ProactiveReport } from './proactive'
import type { AgentTrigger } from './trigger-db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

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
  await Promise.all([cancelHeartbeat(trigger), cancelRoutineAccess(trigger)])
}

async function cancelRoutineAccess(trigger: AgentTrigger) {
  if (trigger._id && trigger.teamId) {
    const { stopWebsiteAccess } = await import('@/lib/website-credentials/cancel')

    await stopWebsiteAccess({
      userId: trigger.userId,
      teamId: trigger.teamId,
      'routine.id': trigger._id.toHexString(),
    })
  }
}

async function cancelHeartbeat(trigger: AgentTrigger) {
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

export { heartbeatWindow } from './heartbeat-context'
export type { HeartbeatScope } from './heartbeat-context'
export { settleRoutine } from './heartbeat-settlement'
