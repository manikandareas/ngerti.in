import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { redactTokenShapes } from '@/lib/secrets/scan'

import { proactiveRoutineFilter } from './proactive'
import { canUseSignal } from './proactive-access'
import { proactiveSignals } from './proactive-signals'
import { occurrenceId, proactiveReports } from './proactive-store'
import { agentTriggers } from './trigger-db'

import type { ProactiveReport } from './proactive'
import type { SourceReference, StoredReport } from './proactive-store'
import type { HeartbeatScope } from './routine-heartbeat'
import type { ClientSession, ObjectId } from 'mongodb'

export const NORMAL_BATCH_MS = 60_000
const denied = () =>
  new AppError(
    403,
    'not_proactive_turn',
    'A verified active proactive check or Bot-started Goal is required.',
  )

/** Plain, short data only. Clickable destinations come exclusively from revalidated source records. */
export async function safeSummary(input: string) {
  return (await redactTokenShapes(input))
    .replace(/(?:https?:\/\/|www\.|javascript:|data:|file:\/\/|mailto:)\S+/giu, '')
    .replace(/[*\x60[\]]/gu, '')
    .replace(/[\p{Cc}\p{Cf}<>]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 500)
}

export function newReport(
  scope: HeartbeatScope,
  streamId: string,
  occurrence: string,
  kind: StoredReport['kind'],
  report: ProactiveReport,
  refs: SourceReference,
  now: Date,
  manual = false,
): StoredReport {
  const { teamId, ownerId, sessionId: sourceBotId } = scope
  const immediate = manual || report.priority === 'urgent'
  const delay = immediate || report.priority === 'digest' ? 0 : NORMAL_BATCH_MS

  return {
    _id: occurrenceId(
      teamId,
      ownerId,
      sourceBotId,
      kind,
      occurrence,
      report.topic_key,
      report.change,
    ),
    teamId,
    ownerId,
    sourceBotId,
    streamId,
    kind,
    topic: report.topic_key,
    priority: report.priority,
    ...(manual ? { manual } : {}),
    ...(report.change ? { change: report.change } : {}),
    summary: report.summary,
    fingerprint: occurrenceId(report.summary),
    refs,
    createdAt: now,
    eligibleAt: new Date(now.getTime() + delay),
    status: 'pending',
  }
}

async function attachSignals(
  refs: SourceReference,
  scope: HeartbeatScope,
  ids: ObjectId[] | undefined,
  session: ClientSession,
) {
  if (!ids?.length) return
  const { teamId, ownerId, sessionId: botSessionId } = scope
  const signals = await proactiveSignals()
    .find({ _id: { $in: ids }, teamId, ownerId, botSessionId }, { session })
    .toArray()

  if (signals.length !== ids.length) throw denied()
  refs.signals = []
  for (const signal of signals) {
    if (!(await canUseSignal(scope, botSessionId, signal))) throw denied()
    refs.signals.push({
      ...(signal.ref ? { ref: signal.ref } : {}),
      ...(signal.accountRef ? { accountRef: signal.accountRef } : {}),
    })
  }
}

export async function recordFinding(
  scope: HeartbeatScope,
  streamId: string,
  input: ProactiveReport,
) {
  const { ownerId, teamId, sessionId } = scope
  const filter = {
    ...proactiveRoutineFilter(teamId, ownerId, sessionId),
    enabled: true,
    'heartbeatRun.streamId': streamId,
  }
  const topic = input.topic_key.trim()
  const quiet = { status: 'suppressed', deliver: false } as const

  if (!topic || /^digest:/iu.test(topic)) return quiet
  const summary = await safeSummary(input.summary)

  if (!summary) return quiet
  const { workspaceGoals } = await import('./workspace-goals')
  let row: StoredReport | undefined
  let duplicate = false
  const now = new Date()

  try {
    await withTransaction(async (session) => {
      const trigger = await agentTriggers().findOne(filter, { session })
      const check = trigger?.heartbeatRun
      const refs: SourceReference = {}
      let occurrence: string

      if (check && trigger?.proactive) {
        refs.triggerId = trigger._id.toHexString()
        occurrence = occurrenceId(
          refs.triggerId,
          check.manual ? streamId : check.scheduledFor.getTime(),
        )
        await attachSignals(refs, scope, check.signalIds, session)
        const fenced = await agentTriggers().updateOne(
          filter,
          {
            $set: { 'heartbeatRun.reportRecorded': true },
            $unset: { 'heartbeatRun.reportFailed': '' },
          },
          { session },
        )

        if (!fenced.matchedCount) throw denied()
      } else {
        const goal = await workspaceGoals().findOneAndUpdate(
          {
            teamId,
            ownerId,
            sessionId,
            state: 'active',
            startedBy: 'bot',
            'inFlight.streamId': streamId,
          },
          { $set: { 'inFlight.reportRecorded': true } },
          { session, returnDocument: 'after' },
        )

        if (!goal) throw denied()
        refs.goalId = goal._id
        occurrence = occurrenceId(goal._id, goal.generation, goal.inFlight!.startedAt.getTime())
      }
      row = newReport(
        scope,
        streamId,
        occurrence,
        'finding',
        { ...input, topic_key: topic, summary },
        refs,
        now,
        check?.manual,
      )
      const saved = await proactiveReports().updateOne(
        { _id: row._id },
        { $setOnInsert: row },
        { session, upsert: true },
      )

      duplicate = saved.upsertedCount === 0
    })
  } catch (error) {
    if (
      row &&
      (await proactiveReports()
        .findOne({ _id: row._id }, { projection: { _id: 1 } })
        .catch(() => null))
    )
      return { status: 'duplicate', deliver: false } as const
    await agentTriggers()
      .updateOne(filter, { $set: { 'heartbeatRun.reportFailed': true } })
      .catch(() => {})
    if (error instanceof AppError) throw error
    throw new AppError(
      503,
      'report_unavailable',
      'The report could not be stored. Retry the same report.',
    )
  }
  if (row?.manual || row?.priority === 'urgent') {
    const { dispatchProactive } = await import('./proactive-delivery')

    await dispatchProactive(scope, new Date(), 'immediate').catch(() => {}) // Durable worker retries.
  }

  return { status: duplicate ? 'duplicate' : 'recorded', deliver: false } as const
}

/** Called in the same transaction as the resource insert. Neither can survive without the other. */
export async function recordResponsibility(
  scope: HeartbeatScope,
  streamId: string,
  kind: 'goal' | 'watch',
  id: string,
  title: string,
  session: ClientSession,
) {
  const trigger = await agentTriggers().findOne(
    {
      ...proactiveRoutineFilter(scope.teamId, scope.ownerId, scope.sessionId),
      enabled: true,
      'heartbeatRun.streamId': streamId,
    },
    { session },
  )

  if (!trigger) {
    const { workspaceGoals } = await import('./workspace-goals')

    if (
      !(await workspaceGoals().findOne(
        { ...scope, startedBy: 'bot', 'inFlight.streamId': streamId },
        { session },
      ))
    )
      throw denied()
  }
  const row = newReport(
    scope,
    streamId,
    id,
    kind,
    {
      topic_key: `${kind}:${id}`,
      priority: 'normal',
      summary: await safeSummary(title),
    },
    kind === 'goal' ? { goalId: id } : { watchId: id },
    new Date(),
    trigger?.heartbeatRun?.manual,
  )

  if (trigger?.heartbeatRun) {
    row.refs.triggerId = trigger._id.toHexString()
    await attachSignals(row.refs, scope, trigger.heartbeatRun.signalIds, session)
  }
  // Wait for the originating turn to close, or recover if the producer disappears.
  row.eligibleAt = new Date(row.createdAt.getTime() + NORMAL_BATCH_MS)
  await proactiveReports().insertOne(row, { session })
}

export async function closeProactiveTurn(scope: HeartbeatScope, streamId: string) {
  const filter = {
    teamId: scope.teamId,
    ownerId: scope.ownerId,
    sourceBotId: scope.sessionId,
    streamId,
    status: 'pending' as const,
  }
  const receipt = await proactiveReports().findOne({ ...filter, kind: { $in: ['goal', 'watch'] } })

  if (!receipt) return
  await proactiveReports().updateMany(filter, { $min: { eligibleAt: new Date() } })
  const { dispatchProactive } = await import('./proactive-delivery')

  await dispatchProactive(scope)
}
