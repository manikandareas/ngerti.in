import { withTransaction } from '@/lib/db'
import { isProactiveRoutine } from './proactive'
import { consumeSignals, rearmSignals } from './proactive-signals'
import { occurrenceId, proactiveDeliveries, proactiveReports } from './proactive-store'
import { advanceRoutineLoop } from './routine-loop'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { writeTrigger } from './trigger-history'
import { checkRoutineFile } from './workspace-goal-evidence'

import { heartbeatBinding } from './heartbeat-context'
import type { HeartbeatScope } from './heartbeat-context'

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
