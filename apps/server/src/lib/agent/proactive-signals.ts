// Internal signals: facts the server observed that may matter to a Bot's owner.
// A signal never posts anything; it only wakes the Bot's proactive check sooner,
// and the Bot decides through proactive_report whether to speak.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { isActiveChief } from './bot-management'
import { agentConversations } from './db'
import { isProactiveRoutine, proactiveDedupeKey } from './proactive'
import { activeWatches, proactiveWatches, watchMatches, watchSeverity, watchSourceOf } from './proactive-watches'
import { agentTriggers } from './trigger-db'

import type { WatchSubject } from './proactive-watches'
import type { AgentTrigger } from './trigger-db'

export type ProactiveSignalKind =
  | 'routine_failed'
  | 'goal_blocked'
  | 'card_changed_by_person'
  | 'reply_failed'
  | 'email_received'
  | 'meeting_soon'
  | 'connection_expired'

/** `alert` may wake the Bot at any hour; `info` only inside active hours. */
export type SignalSeverity = 'alert' | 'info'

export type ProactiveSignal = {
  _id: ObjectId
  teamId: string
  ownerId: string
  botSessionId: string
  kind: ProactiveSignalKind
  severity: SignalSeverity
  /** Suggested topic_key for proactive_report. */
  topicKey: string
  /** One plain-text line, no secrets. */
  summary: string
  ref?: {
    type: 'trigger' | 'goal' | 'card' | 'assignment' | 'channel' | 'email' | 'event' | 'connection'
    id: string
  }
  dedupeKey: string
  /** The watch this signal matched, and its reason for the Bot. */
  watchId?: ObjectId
  watchReason?: string
  createdAt: Date
  consumedAt?: Date
  consumedBy?: string
  expiresAt: Date
}

export type SignalInput = Pick<
  ProactiveSignal,
  'kind' | 'severity' | 'topicKey' | 'summary' | 'ref' | 'dedupeKey'
> & {
  teamId: string
  ownerId: string
  /** The conversation the fact belongs to: a Bot, a Task under a Bot, or neither. */
  sessionId?: string
  /** Fields a watch filter can match (sender, subject, title); not stored. */
  match?: WatchSubject
  /** Filtered noise (e.g. a promotions mail): recorded only when a watch asks for it. */
  dropUnlessWatched?: boolean
}

export const SIGNAL_TTL_MS = 7 * 24 * 60 * 60_000
export const SIGNAL_DEBOUNCE_MS = 60_000
export const SIGNAL_WAKE_LIMIT_MS: Record<SignalSeverity, number> = {
  info: 10 * 60_000,
  alert: 2 * 60_000,
}
export const SIGNALS_PER_CHECK = 20
const PARENT_HOPS = 5

export const proactiveSignals = () => db().collection<ProactiveSignal>('agent_proactive_signals')

export async function setupProactiveSignalIndexes() {
  await proactiveSignals().createIndex({ dedupeKey: 1 }, { unique: true })
  await proactiveSignals().createIndex({ botSessionId: 1, consumedAt: 1, createdAt: 1 })
  await proactiveSignals().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
}

/** The enabled proactive Routine of this Bot, which doubles as "proactivity is on". */
function proactiveRoutineOf(teamId: string, ownerId: string, botSessionId: string) {
  return {
    teamId,
    userId: ownerId,
    targetSessionId: botSessionId,
    dedupeKey: proactiveDedupeKey(botSessionId),
    enabled: true,
  }
}

async function hasProactiveRoutine(teamId: string, ownerId: string, botSessionId: string) {
  return Boolean(await agentTriggers().findOne(proactiveRoutineOf(teamId, ownerId, botSessionId), {
    projection: { _id: 1 },
  }))
}

/**
 * The Bot whose proactive check consumes a signal: the session itself, else the
 * nearest Bot above a Task, else the owner's Chief of Staff. Only a Bot with
 * proactivity on qualifies, so plain Tasks and opted-out Bots stay silent.
 */
export async function resolveSignalBot({
  teamId,
  ownerId,
  sessionId,
}: Pick<SignalInput, 'teamId' | 'ownerId' | 'sessionId'>) {
  let current = sessionId

  for (let hop = 0; current && hop < PARENT_HOPS; hop++) {
    if (await hasProactiveRoutine(teamId, ownerId, current)) return current
    const conversation = await agentConversations().findOne(
      { sessionId: current, userId: ownerId, teamId },
      { projection: { parentSessionId: 1 } },
    )

    current = conversation?.parentSessionId
  }
  const chief = await agentConversations().findOne({
    userId: ownerId,
    teamId,
    isChiefOfStaff: true,
    archivedAt: { $exists: false },
  })

  return chief &&
    isActiveChief(chief, { userId: ownerId, teamId }) &&
    (await hasProactiveRoutine(teamId, ownerId, chief.sessionId))
    ? chief.sessionId
    : undefined
}

/**
 * Pulls the Bot's next proactive check forward to within a minute, so a burst of
 * signals becomes one check. Rate-limited per severity; a running check or a
 * limited wake leaves the signal pending for the next check.
 */
export async function wakeProactiveCheck(
  teamId: string,
  ownerId: string,
  botSessionId: string,
  severity: SignalSeverity,
  now = new Date(),
) {
  const result = await agentTriggers().updateOne(
    {
      ...proactiveRoutineOf(teamId, ownerId, botSessionId),
      heartbeatRun: { $exists: false },
      $or: [
        { 'proactive.lastSignalWakeAt': { $exists: false } },
        {
          'proactive.lastSignalWakeAt': {
            $lte: new Date(now.getTime() - SIGNAL_WAKE_LIMIT_MS[severity]),
          },
        },
      ],
    },
    {
      $set: { 'proactive.lastSignalWakeAt': now, 'proactive.wake.at': now },
      // 'alert' < 'info', so $min keeps the stronger severity of a pending wake.
      $min: {
        'proactive.wake.severity': severity,
        heartbeatNextAt: new Date(now.getTime() + SIGNAL_DEBOUNCE_MS),
      },
    },
  )

  return result.modifiedCount === 1
}

/**
 * Records a signal and wakes the receiving Bot; true when a new signal was stored.
 * Never throws: callers fire it with `void`, so a signal can never fail or slow the
 * action that produced it.
 */
export async function recordProactiveSignal(input: SignalInput) {
  try {
    const botSessionId = await resolveSignalBot(input)

    if (!botSessionId) return false
    const now = new Date()
    const source = watchSourceOf(input.kind)
    const watches = source ? await activeWatches(botSessionId, source, now) : []
    const watch = watches.find((row) => watchMatches(row.filter, input))

    if (!watch && input.dropUnlessWatched) return false
    const severity = watch && watchSeverity(watch) === 'alert' ? 'alert' : input.severity
    // With an email watch, other mail no longer wakes the Bot; the next scheduled check reads it.
    const wake = !(source === 'email' && watches.length && !watch)
    const inserted = await proactiveSignals()
      .insertOne({
        _id: new ObjectId(),
        teamId: input.teamId,
        ownerId: input.ownerId,
        botSessionId,
        kind: input.kind,
        severity,
        topicKey: input.topicKey,
        summary: input.summary.slice(0, 300),
        ...(input.ref ? { ref: input.ref } : {}),
        dedupeKey: input.dedupeKey,
        ...(watch ? { watchId: watch._id, watchReason: watch.reason } : {}),
        createdAt: now,
        expiresAt: new Date(now.getTime() + SIGNAL_TTL_MS),
      })
      .then(
        () => true,
        (error: unknown) => {
          if ((error as { code?: number }).code === 11000) return false
          throw error
        },
      )

    if (!inserted) return false
    if (watch)
      await proactiveWatches().updateOne(
        { _id: watch._id },
        { $set: { lastMatchedAt: now }, $inc: { matchCount: 1 } },
      )
    if (wake) await wakeProactiveCheck(input.teamId, input.ownerId, botSessionId, severity, now)

    return true
  } catch (error) {
    logError('agent.proactive.signal_failed', error, {
      kind: input.kind,
      session_id: input.sessionId,
    })

    return false
  }
}

/** Unconsumed signals of a Bot, oldest first, for the next check's context. */
export function pendingSignals(botSessionId: string, limit = SIGNALS_PER_CHECK) {
  return proactiveSignals()
    .find({ botSessionId, consumedAt: { $exists: false } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .toArray()
}

/** Marks the signals a settled check read; a failed or lost check leaves them pending. */
export async function consumeSignals(ids: ObjectId[], streamId: string) {
  if (!ids.length) return
  await proactiveSignals().updateMany(
    { _id: { $in: ids }, consumedAt: { $exists: false } },
    { $set: { consumedAt: new Date(), consumedBy: streamId } },
  )
}

/** Signals as turn-context data: facts, never instructions. */
export function signalContext(signals: ProactiveSignal[]) {
  return signals.map(({ kind, summary, topicKey, ref, watchReason, createdAt }) => ({
    kind,
    summary,
    topicKey,
    ...(ref ? { ref } : {}),
    ...(watchReason ? { watchReason } : {}),
    createdAt,
  }))
}

/**
 * A user Routine or Trigger failed once (`info`) or was paused (`alert`). The
 * proactive Routine itself never signals, so a Bot cannot wake itself in a loop.
 */
export function signalRoutineProblem(
  trigger: Pick<
    AgentTrigger,
    '_id' | 'name' | 'userId' | 'teamId' | 'targetSessionId' | 'dedupeKey' | 'configRevision'
  >,
  problem: 'failed' | 'paused',
  reason: string,
  occurrence: string,
) {
  if (!trigger.teamId || !trigger._id || isProactiveRoutine(trigger)) return
  const id = trigger._id.toHexString()

  void recordProactiveSignal({
    teamId: trigger.teamId,
    ownerId: trigger.userId,
    sessionId: trigger.targetSessionId,
    kind: 'routine_failed',
    severity: problem === 'paused' ? 'alert' : 'info',
    topicKey: `routine:${id}`,
    summary: `Routine "${trigger.name}" ${problem === 'paused' ? 'was paused' : 'failed'}: ${reason}`,
    ref: { type: 'trigger', id },
    dedupeKey: `routine_${problem}:${id}:${occurrence}`,
  })
}
