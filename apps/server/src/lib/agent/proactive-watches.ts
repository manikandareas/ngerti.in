// Watches: what a Bot was asked to keep an eye on. A watch only filters and re-ranks
// signals the server already records (proactive-signals.ts); it never adds a source,
// a connection or access.
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { agentConversations } from './db/shared'

import type { ProactiveSignalKind, SignalSeverity } from './proactive-signals'

export const WATCH_LIMIT = 20
export const WATCHES_PER_TURN = 5
export const WATCH_DEFAULT_DAYS = 7
export const WATCH_MAX_DAYS = 30

const text = (max: number) => z.string().trim().min(1).max(max)

export const watchFilterSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('email'),
    from: z.array(text(200)).min(1).max(10).optional(),
    subjectContains: text(200).optional(),
    threadId: text(200).optional(),
  }),
  z.strictObject({ source: z.literal('card'), cardId: text(100) }),
  z.strictObject({ source: z.literal('goal'), goalId: text(100) }),
  z.strictObject({ source: z.literal('routine'), triggerId: text(100) }),
  z.strictObject({ source: z.literal('meeting'), titleContains: text(200) }),
])

export type WatchFilter = z.infer<typeof watchFilterSchema>

export type ProactiveWatch = {
  _id: ObjectId
  teamId: string
  ownerId: string
  botSessionId: string
  filter: WatchFilter
  /** Shown to the user, one sentence. */
  reason: string
  severity: SignalSeverity
  /** A person confirmed an `alert` watch; until then it acts as `info`. */
  confirmedAt?: Date
  /** The turn that created it, for the per-turn limit and the proactive visibility gate. */
  streamId?: string
  createdAt: Date
  expiresAt: Date
  lastMatchedAt?: Date
  matchCount: number
}

/** What a signal offers for matching; never stored. */
export type WatchSubject = { from?: string; subject?: string; threadId?: string; title?: string }

export const proactiveWatches = () => db().collection<ProactiveWatch>('agent_proactive_watches')

export async function setupProactiveWatchIndexes() {
  await proactiveWatches().createIndex({ botSessionId: 1, 'filter.source': 1, expiresAt: 1 })
  await proactiveWatches().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
}

const SOURCE_OF: Partial<Record<ProactiveSignalKind, WatchFilter['source']>> = {
  email_received: 'email',
  card_changed_by_person: 'card',
  goal_blocked: 'goal',
  routine_failed: 'routine',
  meeting_soon: 'meeting',
}

export const watchSourceOf = (kind: ProactiveSignalKind) => SOURCE_OF[kind]

const contains = (value: string | undefined, part: string) =>
  Boolean(value?.toLowerCase().includes(part.toLowerCase()))

/** Whether a signal matches a watch filter; every given field must match. */
export function watchMatches(
  filter: WatchFilter,
  signal: { kind: ProactiveSignalKind; ref?: { id: string }; match?: WatchSubject },
) {
  if (watchSourceOf(signal.kind) !== filter.source) return false
  const subject = signal.match ?? {}

  switch (filter.source) {
    case 'email':
      return (
        (!filter.from || filter.from.some((from) => contains(subject.from, from))) &&
        (!filter.subjectContains || contains(subject.subject, filter.subjectContains)) &&
        (!filter.threadId || subject.threadId === filter.threadId)
      )
    case 'card':
      return signal.ref?.id === filter.cardId
    case 'goal':
      return signal.ref?.id === filter.goalId
    case 'routine':
      return signal.ref?.id === filter.triggerId
    case 'meeting':
      return contains(subject.title, filter.titleContains)
  }
}

/** A Bot-proposed `alert` watch acts as `info` until a person confirms it. */
export const watchSeverity = (watch: Pick<ProactiveWatch, 'severity' | 'confirmedAt'>) =>
  watch.severity === 'alert' && watch.confirmedAt ? 'alert' : 'info'

export function activeWatches(botSessionId: string, source?: WatchFilter['source'], now = new Date()) {
  return proactiveWatches()
    .find({ botSessionId, ...(source ? { 'filter.source': source } : {}), expiresAt: { $gt: now } })
    .sort({ createdAt: 1 })
    .toArray()
}

export async function createWatch(input: {
  teamId: string
  ownerId: string
  botSessionId: string
  filter: WatchFilter
  reason: string
  severity?: SignalSeverity
  expiresInDays?: number
  autonomous?: boolean
  streamId?: string
}) {
  const now = new Date()
  const days = Math.min(Math.max(input.expiresInDays ?? WATCH_DEFAULT_DAYS, 1), WATCH_MAX_DAYS)
  const watch: ProactiveWatch = {
    _id: new ObjectId(),
    teamId: input.teamId,
    ownerId: input.ownerId,
    botSessionId: input.botSessionId,
    filter: input.filter,
    reason: input.reason,
    severity: input.severity ?? 'info',
    ...(input.streamId ? { streamId: input.streamId } : {}),
    createdAt: now,
    expiresAt: new Date(now.getTime() + days * 24 * 60 * 60_000),
    matchCount: 0,
  }

  const { teamId, ownerId, botSessionId, streamId } = input

  await withTransaction(async (session) => {
    // A write to the source serializes concurrent checks of both limits.
    const source = await agentConversations().updateOne(
      {
        teamId,
        sessionId: botSessionId,
        userId: ownerId,
        avatar: { $exists: true },
        archivedAt: { $exists: false },
        kind: { $exists: false },
      },
      { $inc: { responsibilityRevision: 1 } },
      { session },
    )

    if (!source.matchedCount) throw new AppError(404, 'watch_not_found', 'Bot not found')
    const filter = { teamId, ownerId, botSessionId }
    const active = await proactiveWatches().countDocuments(
      { ...filter, expiresAt: { $gt: now } },
      { session },
    )

    if (active >= WATCH_LIMIT)
      throw new AppError(429, 'watch_limit', `A Bot keeps at most ${String(WATCH_LIMIT)} watches`)
    if (
      streamId &&
      (await proactiveWatches().countDocuments({ ...filter, streamId }, { session })) >=
        WATCHES_PER_TURN
    )
      throw new AppError(429, 'watch_limit', `At most ${String(WATCHES_PER_TURN)} watches per turn`)
    if (input.autonomous) {
      if (!streamId) throw new AppError(403, 'not_proactive_turn', 'An active check is required.')
      const { recordResponsibility } = await import('./proactive-reports')

      await recordResponsibility(
        { teamId, ownerId, sessionId: botSessionId },
        streamId,
        'watch',
        watch._id.toHexString(),
        watch.reason,
        session,
      )
    }
    await proactiveWatches().insertOne(watch, { session })
  })

  return watch
}

export function watchView(watch: ProactiveWatch) {
  return {
    id: watch._id.toHexString(),
    filter: watch.filter,
    reason: watch.reason,
    severity: watch.severity,
    needsConfirmation: watch.severity === 'alert' && !watch.confirmedAt,
    expiresAt: watch.expiresAt,
    ...(watch.lastMatchedAt ? { lastMatchedAt: watch.lastMatchedAt } : {}),
    matchCount: watch.matchCount,
  }
}

const watchId = (id: unknown) => {
  if (typeof id !== 'string' || !ObjectId.isValid(id))
    throw new AppError(404, 'watch_not_found', 'Watch not found')

  return new ObjectId(id)
}

export async function deleteWatch(botSessionId: string, id: unknown) {
  const deleted = await proactiveWatches().deleteOne({ _id: watchId(id), botSessionId })

  if (!deleted.deletedCount) throw new AppError(404, 'watch_not_found', 'Watch not found')

  return { deleted: true }
}

export async function confirmWatch(botSessionId: string, id: unknown) {
  const watch = await proactiveWatches().findOneAndUpdate(
    { _id: watchId(id), botSessionId, expiresAt: { $gt: new Date() } },
    { $set: { confirmedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!watch) throw new AppError(404, 'watch_not_found', 'Watch not found')

  return watchView(watch)
}
