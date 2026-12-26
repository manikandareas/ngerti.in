import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { ApnsEnvironment } from './apns'
import type { Collection, Filter } from 'mongodb'

export type LiveActivityPhase = 'running' | 'approval' | 'done' | 'stopped' | 'unavailable'
export type LiveActivityStep = 'think' | 'read' | 'edit' | 'execute' | 'search' | 'fetch' | 'other'

// A step that changes within the same phase is sent at most this often.
export const LIVE_ACTIVITY_STEP_MS = 15_000

export type LiveActivityToken = {
  /** The APNs activity token; on Android, which has none, `androidCardToken`. */
  token: string
  userId: string
  platform?: 'android'
  environment: ApnsEnvironment
  /** The phone showing the card; apps from before push-to-start leave it out. */
  deviceId?: string
  /** Older cards without a live sign-in are ended on the next update. */
  authSessionId?: string
  registeredAt?: Date
}

/** A conversation's runtime status and the Live Activities showing it.
 *  A phone has one activity for all its running conversations, so one token
 *  sits on every session that phone's card lists. */
export type LiveActivitySession = {
  sessionId: string
  /** The card's row: the conversation's team (for its link) and title. */
  teamId?: string
  title?: string
  phase?: LiveActivityPhase
  /** What the agent does now, and the step last sent, which may be older. */
  step?: LiveActivityStep
  sentStep?: LiveActivityStep
  sentAt?: Date
  startedAt?: Date
  tokens: LiveActivityToken[]
  updatedAt: Date
}

export type LiveActivityState = { phase: LiveActivityPhase; step: LiveActivityStep }

/** What to send after a new state. `later`: the step waits for its turn, `LIVE_ACTIVITY_STEP_MS` after `sentAt`. */
export type LiveActivityChange = { session: LiveActivitySession; send: 'phase' | 'step' | 'later' }

export type LiveActivityRow = { teamId: string; title: string }

export type LiveActivityStore = {
  /** Records the newest state, or with `null` only releases a step that waits.
   *  Null when there is nothing to send. */
  advance: (
    sessionId: string,
    next: LiveActivityState | null,
    now: Date,
  ) => Promise<LiveActivityChange | null>
  addToken: (
    sessionId: string,
    token: LiveActivityToken,
    row: LiveActivityRow,
  ) => Promise<LiveActivitySession>
  /** Drops the token from every session: its activity is over. With `until`,
   *  sessions updated after it keep the token. */
  removeToken: (token: string, until?: Date) => Promise<void>
  get: (sessionId: string) => Promise<LiveActivitySession | null>
  /** The sessions on one activity's card, most recently updated first. */
  forToken: (token: string) => Promise<LiveActivitySession[]>
  /** Every card token the user's phones registered. */
  tokensForUser: (userId: string) => Promise<LiveActivityToken[]>
}

/** The fields a new state changes and what to send for it; null when nothing changes. */
export function advanceLiveActivity(
  before: LiveActivitySession | null,
  next: LiveActivityState | null,
  now: Date,
): { set: Partial<LiveActivitySession>; send: LiveActivityChange['send'] | null } | null {
  const phase = next?.phase ?? before?.phase
  const step = next?.step ?? before?.step

  if (!phase || !step) return null
  if (phase !== before?.phase) {
    const starts =
      (phase === 'running' || phase === 'approval') &&
      (!before?.startedAt || before.phase === 'done' || before.phase === 'stopped')

    return {
      set: {
        phase,
        step,
        sentStep: step,
        sentAt: now,
        updatedAt: now,
        ...(starts ? { startedAt: now } : {}),
      },
      send: 'phase',
    }
  }
  // Only a running card shows its step.
  if (phase !== 'running') return null
  if (step === before.sentStep) return step === before.step ? null : { set: { step }, send: null }
  if (!before.sentAt || now.getTime() - before.sentAt.getTime() >= LIVE_ACTIVITY_STEP_MS)
    return { set: { step, sentStep: step, sentAt: now }, send: 'step' }
  // One timer per wait: the first step to differ starts it.
  if (!next || before.step === before.sentStep) return { set: { step }, send: 'later' }

  return step === before.step ? null : { set: { step }, send: null }
}

// iOS ends an activity after 8 hours and removes it from the Lock Screen
// 4 hours later; nothing here is useful after that.
const LIVE_ACTIVITY_TTL_SECONDS = 12 * 60 * 60

const sessions = (): Collection<LiveActivitySession> =>
  db().collection<LiveActivitySession>('push_live_activity_sessions')

export async function setupLiveActivityIndexes(): Promise<void> {
  const collection = sessions()

  await collection.createIndex({ sessionId: 1 }, { unique: true, name: 'live_activity_session' })
  await collection.createIndex({ 'tokens.token': 1 }, { name: 'live_activity_token' })
  await collection.createIndex({ 'tokens.userId': 1 }, { name: 'live_activity_user' })
  await collection.createIndex(
    { updatedAt: 1 },
    { expireAfterSeconds: LIVE_ACTIVITY_TTL_SECONDS, name: 'live_activity_ttl' },
  )
}

export const liveActivityStore: LiveActivityStore = {
  // Every session keeps its phase, so a later watcher's card can join it the
  // moment it starts running.
  async advance(sessionId, next, now) {
    for (;;) {
      const before = await sessions().findOne({ sessionId })
      const change = advanceLiveActivity(before, next, now)

      if (!change) return null
      try {
        // Applies only to the state it was computed from; `null` matches a missing field.
        const session = await sessions().findOneAndUpdate(
          {
            sessionId,
            phase: before?.phase ?? null,
            step: before?.step ?? null,
            sentAt: before?.sentAt ?? null,
          } as Filter<LiveActivitySession>,
          { $set: change.set, $setOnInsert: { tokens: [] } },
          { upsert: !before, returnDocument: 'after' },
        )

        if (session) return change.send && { session, send: change.send }
      } catch (error) {
        // Another state created the session first.
        if (!(error instanceof MongoServerError && error.code === 11000)) throw error
      }
    }
  },
  async addToken(sessionId, token, row) {
    await sessions().updateOne({ sessionId }, { $pull: { tokens: { token: token.token } } })
    const session = await sessions().findOneAndUpdate(
      { sessionId },
      {
        $push: { tokens: { ...token, registeredAt: token.registeredAt ?? new Date() } },
        $set: { ...row, updatedAt: new Date() },
      },
      { upsert: true, returnDocument: 'after' },
    )

    return session!
  },
  async removeToken(token, until) {
    await sessions().updateMany(
      { 'tokens.token': token, ...(until ? { updatedAt: { $lte: until } } : {}) },
      { $pull: { tokens: { token } } },
    )
  },
  async get(sessionId) {
    return sessions().findOne({ sessionId })
  },
  async forToken(token) {
    return sessions().find({ 'tokens.token': token }).sort({ updatedAt: -1 }).toArray()
  },
  async tokensForUser(userId) {
    const listed = await sessions()
      .find({ 'tokens.userId': userId }, { projection: { tokens: 1 } })
      .toArray()
    const tokens = new Map(
      listed
        .flatMap((s) => s.tokens)
        .filter((t) => t.userId === userId)
        .map((t) => [t.token, t]),
    )

    return [...tokens.values()]
  },
}
