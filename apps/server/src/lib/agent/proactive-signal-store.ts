import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { canUseSignal } from './proactive-access'

import type { ProactiveReport } from './proactive'
import type { WatchSubject } from './proactive-watches'
import type { HeartbeatScope } from './routine-heartbeat'
import type { ClientSession, ObjectId } from 'mongodb'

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
    boardId?: string
  }
  /** Private connection binding, never included in the model context. */
  accountRef?: { id: string; source: string; accountId: string }
  dedupeKey: string
  /** The watch this signal matched, and its reason for the Bot. */
  watchId?: ObjectId
  watchReason?: string
  createdAt: Date
  narrowed?: true
  consumedAt?: Date
  consumedBy?: string
  expiresAt: Date
}

export type SignalInput = Pick<
  ProactiveSignal,
  'kind' | 'severity' | 'topicKey' | 'summary' | 'ref' | 'accountRef' | 'dedupeKey'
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

export const proactiveSignals = () => db().collection<ProactiveSignal>('agent_proactive_signals')

export async function setupProactiveSignalIndexes() {
  await proactiveSignals().createIndex({ dedupeKey: 1 }, { unique: true })
  await proactiveSignals().createIndex({ botSessionId: 1, consumedAt: 1, createdAt: 1 })
  await proactiveSignals().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
}

// Alert-first selection also applies when a check deferred or recovered from a lost producer.
export async function pendingSignals(
  botSessionId: string,
  limit = SIGNALS_PER_CHECK,
  scope?: { teamId: string; ownerId: string },
) {
  const rows = await proactiveSignals()
    .find({
      botSessionId,
      consumedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
      ...(scope ? { teamId: scope.teamId, ownerId: scope.ownerId } : {}),
    })
    .sort({ severity: 1, createdAt: 1, _id: 1 })
    .limit(limit * 2)
    .toArray()

  if (!scope) return rows.slice(0, limit)
  const valid: ProactiveSignal[] = []

  for (const row of rows) {
    if (await canUseSignal(scope, botSessionId, row)) valid.push(row)
    else await proactiveSignals().deleteOne({ _id: row._id, consumedAt: { $exists: false } })
    if (valid.length >= limit) break
  }

  return valid
}

/** Marks the signals a settled check read; a failed or lost check leaves them pending. */
export async function consumeSignals(
  ids: ObjectId[],
  streamId: string,
  binding?: { teamId: string; sessionId: string; ownerId: string },
  session?: ClientSession,
) {
  if (!ids.length) return
  await proactiveSignals().updateMany(
    {
      _id: { $in: ids },
      consumedAt: { $exists: false },
      ...(binding
        ? { teamId: binding.teamId, ownerId: binding.ownerId, botSessionId: binding.sessionId }
        : {}),
    },
    { $set: { consumedAt: new Date(), consumedBy: streamId } },
    { session },
  )
}

/** Signals as turn-context data: facts, never instructions. */
export function signalContext(signals: ProactiveSignal[]) {
  return signals.map(({ kind, summary, topicKey, ref, watchReason, createdAt }, index) => ({
    source_index: index + 1,
    kind,
    summary,
    topicKey,
    ...(ref ? { ref } : {}),
    ...(watchReason ? { watchReason } : {}),
    createdAt,
  }))
}

/**
 * One independently removable summary per source. Indices refer to the admission
 * snapshot, never to the order of a database query or a model-supplied resource id.
 */
export async function findingSignal(
  scope: HeartbeatScope,
  input: ProactiveReport,
  ids: ObjectId[] | undefined,
  session: ClientSession,
) {
  const denied = () =>
    new AppError(403, 'not_proactive_turn', 'This check can no longer access the source.')
  const invalid = () =>
    new AppError(
      400,
      'report_source_required',
      'Use the exact source_index and topicKey of one signal from this check. Submit separate findings for other signals.',
    )
  const index = input.source_index

  if (!ids?.length) {
    if (index !== undefined) throw invalid()

    return
  }
  if (index !== undefined && (!Number.isInteger(index) || index < 1 || index > ids.length))
    throw invalid()
  const { teamId, ownerId, sessionId: botSessionId } = scope
  const wanted = index === undefined ? ids : [ids[index - 1]!]
  const signals = await proactiveSignals()
    .find(
      {
        _id: { $in: wanted },
        teamId,
        ownerId,
        botSessionId,
        consumedAt: { $exists: false },
        expiresAt: { $gt: new Date() },
      },
      { session },
    )
    .toArray()

  if (signals.length !== wanted.length) throw denied()
  const matches = signals.filter((signal) => signal.topicKey === input.topic_key.trim())

  if (matches.length !== 1) throw invalid()
  const signal = matches[0]!

  if (!(await canUseSignal(scope, botSessionId, signal))) throw denied()

  return signal
}
