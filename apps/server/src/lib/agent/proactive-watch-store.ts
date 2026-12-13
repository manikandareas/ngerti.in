import { ObjectId } from 'mongodb'
import { db } from '@/lib/db'
import type { SignalSeverity } from './proactive-signals'
import type { WatchFilter } from './proactive-watch-filter'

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
