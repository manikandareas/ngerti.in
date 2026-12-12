// Internal signals: facts the server observed that may matter to a Bot's owner.
// A signal never posts anything; it only wakes the Bot's proactive check sooner,
// and the Bot decides through proactive_report whether to speak.
import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'
import { logError } from '@/lib/observability'

import { liveChief } from './chief-store'
import { agentConversations } from './db'
import { isProactiveRoutine, proactiveRoutineFilter } from './proactive'
import { canUseSignal } from './proactive-access'
import {
  activeWatches,
  proactiveWatches,
  watchMatches,
  watchSeverity,
  watchSourceOf,
} from './proactive-watches'
import { agentTriggers } from './trigger-db'

import {
  proactiveSignals,
  SIGNAL_DEBOUNCE_MS,
  SIGNAL_TTL_MS,
  SIGNAL_WAKE_LIMIT_MS,
} from './proactive-signal-store'
import type { SignalInput, SignalSeverity } from './proactive-signal-store'
import type { AgentTrigger } from './trigger-db'

const PARENT_HOPS = 5

export * from './proactive-signal-store'

/** The enabled proactive Routine of this Bot, which doubles as "proactivity is on". */
function proactiveRoutineOf(teamId: string, ownerId: string, botSessionId: string) {
  return {
    ...proactiveRoutineFilter(teamId, ownerId, botSessionId),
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
  if (!(await getTeamMembership(ownerId, teamId))) return
  let current = sessionId

  for (let hop = 0; current && hop < PARENT_HOPS; hop++) {
    const conversation = await agentConversations().findOne(
      { sessionId: current, userId: ownerId, teamId },
      { projection: { parentSessionId: 1, avatar: 1, archivedAt: 1, kind: 1 } },
    )

    if (!conversation || conversation.archivedAt) return
    if (conversation.avatar && !conversation.kind) {
      return (await hasProactiveRoutine(teamId, ownerId, current)) ? current : undefined
    }
    current = conversation.parentSessionId
  }
  const chief = (await liveChief({ ownerId, teamId }))?.bot

  return chief && (await hasProactiveRoutine(teamId, ownerId, chief.sessionId))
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
  const base = {
    ...proactiveRoutineOf(teamId, ownerId, botSessionId),
    heartbeatRun: { $exists: false },
  }
  const key = 'proactive.lastWake.' + severity
  const earliest = new Date(now.getTime() - SIGNAL_WAKE_LIMIT_MS[severity])
  const result = await agentTriggers().updateOne(
    {
      ...base,
      $or: [{ [key]: { $exists: false } }, { [key]: { $lte: earliest } }],
    },
    {
      $set: { [key]: now, 'proactive.wake.at': now },
      $min: {
        'proactive.wake.severity': severity,
        heartbeatNextAt: new Date(now.getTime() + SIGNAL_DEBOUNCE_MS),
      },
    },
  )

  if (!result.matchedCount && severity === 'alert') {
    const row = await agentTriggers().findOne(base, { projection: { 'proactive.lastWake': 1 } })
    const last = row?.proactive?.lastWake?.alert

    if (last)
      await agentTriggers().updateOne(
        { ...base, [key]: last },
        {
          $set: { 'proactive.wake.at': now },
          $min: {
            'proactive.wake.severity': 'alert',
            heartbeatNextAt: new Date(last.getTime() + SIGNAL_WAKE_LIMIT_MS.alert),
          },
        },
      )
  }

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

    if (input.ref && !(await canUseSignal(input, botSessionId, input))) return false
    const matches = watches
      .filter(
        (row) =>
          row.teamId === input.teamId &&
          row.ownerId === input.ownerId &&
          watchMatches(row.filter, input),
      )
      .sort(
        (a, b) =>
          Number(watchSeverity(b) === 'alert') - Number(watchSeverity(a) === 'alert') ||
          Number(b.filter.source === 'email' && !!b.filter.threadId) -
            Number(a.filter.source === 'email' && !!a.filter.threadId) ||
          Object.keys(b.filter).length - Object.keys(a.filter).length ||
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a._id.toHexString().localeCompare(b._id.toHexString()),
      )
    const watch = matches[0]

    if (!watch && input.dropUnlessWatched) return false
    const severity = watch && watchSeverity(watch) === 'alert' ? 'alert' : input.severity
    // With an email watch, other mail no longer wakes the Bot; the next scheduled check reads it.
    const wake = !(source === 'email' && watches.length && !watch)

    try {
      await withTransaction(async (session) => {
        await proactiveSignals().insertOne(
          {
            _id: new ObjectId(),
            teamId: input.teamId,
            ownerId: input.ownerId,
            botSessionId,
            kind: input.kind,
            severity,
            topicKey: input.topicKey,
            summary: input.summary.slice(0, 300),
            ...(input.ref ? { ref: input.ref } : {}),
            ...(input.accountRef ? { accountRef: input.accountRef } : {}),
            dedupeKey: [input.teamId, input.ownerId, botSessionId, input.dedupeKey].join(':'),
            ...(!wake ? { narrowed: true } : {}),
            ...(watch ? { watchId: watch._id, watchReason: watch.reason } : {}),
            createdAt: now,
            expiresAt: new Date(now.getTime() + SIGNAL_TTL_MS),
          },
          { session },
        )
        if (matches.length)
          await proactiveWatches().updateMany(
            {
              _id: { $in: matches.map((match) => match._id) },
              teamId: input.teamId,
              ownerId: input.ownerId,
            },
            { $set: { lastMatchedAt: now }, $inc: { matchCount: 1 } },
            { session },
          )
      })
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return false
      throw error
    }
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

export async function rearmSignals(teamId: string, ownerId: string, botSessionId: string) {
  const pending = await proactiveSignals().findOne(
    {
      teamId,
      ownerId,
      botSessionId,
      consumedAt: { $exists: false },
      narrowed: { $ne: true },
      expiresAt: { $gt: new Date() },
    },
    { sort: { severity: 1, createdAt: 1 }, projection: { severity: 1 } },
  )

  if (pending) await wakeProactiveCheck(teamId, ownerId, botSessionId, pending.severity)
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
