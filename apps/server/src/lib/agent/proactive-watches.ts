// Watches: what a Bot was asked to keep an eye on. A watch only filters and re-ranks
// signals the server already records (proactive-signals.ts); it never adds a source,
// a connection or access.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { agentConversations } from './db/shared'
import { proactiveRoutineFilter } from './proactive'
import { proactiveReports } from './proactive-store'
import { filterKey } from './proactive-watch-filter'
import { agentTriggers } from './trigger-db'

import type { SignalSeverity } from './proactive-signals'
import type { WatchFilter } from './proactive-watch-filter'

export { watchFilterSchema, watchMatches, watchSourceOf } from './proactive-watch-filter'
export type { WatchFilter, WatchSubject } from './proactive-watch-filter'

export const WATCH_LIMIT = 20
export const WATCHES_PER_TURN = 5
export const WATCH_DEFAULT_DAYS = 7
export const WATCH_MAX_DAYS = 30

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
  /** Only a Watch explicitly requested in this shared conversation can be managed there. */
  groupId?: string
  createdAt: Date
  expiresAt: Date
  lastMatchedAt?: Date
  matchCount: number
}

export const proactiveWatches = () => db().collection<ProactiveWatch>('agent_proactive_watches')

export async function setupProactiveWatchIndexes() {
  await proactiveWatches().createIndex({ botSessionId: 1, 'filter.source': 1, expiresAt: 1 })
  await proactiveWatches().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
}

/** A Bot-proposed `alert` watch acts as `info` until a person confirms it. */
export const watchSeverity = (watch: Pick<ProactiveWatch, 'severity' | 'confirmedAt'>) =>
  watch.severity === 'alert' && watch.confirmedAt ? 'alert' : 'info'

export function activeWatches(
  botSessionId: string,
  source?: WatchFilter['source'],
  now = new Date(),
) {
  return proactiveWatches()
    .find({ botSessionId, ...(source ? { 'filter.source': source } : {}), expiresAt: { $gt: now } })
    .sort({ createdAt: 1 })
    .toArray()
}

export function watchCapacity(active: number) {
  return { active, limit: WATCH_LIMIT, remaining: Math.max(0, WATCH_LIMIT - active) }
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
  groupId?: string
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
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(input.streamId ? { streamId: input.streamId } : {}),
    createdAt: now,
    expiresAt: new Date(now.getTime() + days * 24 * 60 * 60_000),
    matchCount: 0,
  }

  const { teamId, ownerId, botSessionId, streamId } = input
  let result:
    | {
        watch: ProactiveWatch
        capacity: ReturnType<typeof watchCapacity>
        turnRemaining?: number
      }
    | undefined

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
    const active = await proactiveWatches()
      .find({ ...filter, expiresAt: { $gt: now } }, { session })
      .toArray()

    const capacity = watchCapacity(active.length)
    const key = filterKey(input.filter)
    const existing = active.find((item) => filterKey(item.filter) === key)

    if (existing) {
      if (input.groupId && input.groupId !== existing.groupId)
        throw new AppError(
          409,
          'watch_conflict',
          'Ask the owner to manage this Watch in a private chat.',
        )
      if (existing.severity !== watch.severity)
        throw new AppError(
          409,
          'watch_conflict',
          'This Watch is already active with a different alert setting. Keep it until the owner chooses to replace it.',
        )
      result = { watch: existing, capacity }

      return
    }
    if (!capacity.remaining)
      throw new AppError(
        429,
        'watch_limit',
        `All ${String(
          WATCH_LIMIT,
        )} Watch slots are in use. Keep existing Watches and ask the owner which to remove.`,
        capacity,
      )
    let turnRemaining: number | undefined

    if (input.autonomous) {
      if (!streamId) throw new AppError(403, 'not_proactive_turn', 'An active check is required.')
      const trigger = await agentTriggers().findOne(
        {
          ...proactiveRoutineFilter(teamId, ownerId, botSessionId),
          'heartbeatRun.streamId': streamId,
        },
        { session, projection: { 'heartbeatRun.occurrence': 1 } },
      )
      const checkId = trigger?.heartbeatRun?.occurrence
      // The receipt survives a deletion and a lost stream. Neither resets this check's allowance.
      const created = await proactiveReports().countDocuments(
        {
          teamId,
          ownerId,
          sourceBotId: botSessionId,
          kind: 'watch',
          ...(checkId ? { checkId } : { streamId }),
        },
        { session },
      )

      if (created >= WATCHES_PER_TURN)
        throw new AppError(
          429,
          'watch_turn_limit',
          `This proactive check has created ${String(
            WATCHES_PER_TURN,
          )} Watches. Stop adding Watches and report only what was created.`,
          { ...capacity, turnRemaining: 0 },
        )
      turnRemaining = WATCHES_PER_TURN - created - 1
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
    result = { watch, capacity: watchCapacity(active.length + 1), turnRemaining }
  })

  if (!result) throw new AppError(409, 'watch_conflict', 'Could not save this Watch.')

  return {
    ...result.watch,
    capacity: result.capacity,
    alreadyWatching: result.watch !== watch,
    turnRemaining: result.turnRemaining,
  }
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

export async function deleteWatch(botSessionId: string, id: unknown, groupId?: string) {
  const deleted = await proactiveWatches().deleteOne({
    _id: watchId(id),
    botSessionId,
    ...(groupId ? { groupId } : {}),
  })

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
