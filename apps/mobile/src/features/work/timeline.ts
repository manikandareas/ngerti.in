// Today's Routines on one line of time. The server keeps no log of runs, only the latest one of each.
import { botOf, byId, faceOf, isRunning } from '../chat/bots'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'

export type BotRef = { id: string; name: string; face: FaceOf }

/** The Bot a conversation belongs to, when it has one. */
export function botRef(
  rows: ReadonlyMap<string, AgentConversation>,
  sessionId: string | undefined | null,
): BotRef | undefined {
  const row = rows.get(sessionId ?? '')
  const bot = row && botOf(row, rows)

  return bot && { id: bot.sessionId, name: bot.title, face: faceOf(bot) }
}

type Row = {
  routineId: string
  title: string
  bot?: BotRef
  /** The chat it answers in. */
  chat?: string
  /** Only then may this person pause it or run it now. */
  canManage: boolean
}
export type PastRun = Row & {
  at: number
  /** `waiting` goes on by itself once the plan has quota again. */
  state: 'done' | 'failed' | 'missed' | 'running' | 'waiting'
  code?: 'failed' | 'blocked' | 'check_failed'
}
/** A paused one has no time: the server plans none for it. */
export type ComingRun = Row & { at?: number; paused: boolean }

type Run = Pick<PastRun, 'at' | 'state' | 'code' | 'chat'>

const DELIVERY = {
  preparing: { state: 'running' },
  queued: { state: 'running' },
  started: { state: 'running' },
  completed: { state: 'done' },
  failed: { state: 'failed', code: 'failed' },
  blocked: { state: 'failed', code: 'blocked' },
  waiting: { state: 'waiting' },
} as const
/** A run this fresh may not show in its chat yet. */
const FRESH_MS = 120_000

/** The latest thing that happened to it, of what the listing tells. `busy`: its chat is at work. */
function lastRun(routine: AgentTrigger, busy: boolean, now: number): Run | undefined {
  const { projectDelivery: delivery, targetSessionId: chat } = routine
  const time = (text?: string) => (text ? Date.parse(text) : 0)
  const [fired, ran, missed] = [
    time(routine.lastFiredAt),
    time(routine.lastRunAt),
    time(routine.missedRunAt),
  ]
  const runs: Run[] = []

  if (routine.loopInProgress || routine.proactive?.checkState === 'checking')
    return { at: fired || now, state: 'running', chat }
  // Before `lastRunAt`, so it wins a tie: it says more about the same run.
  if (delivery)
    runs.push({
      at: time(delivery.at),
      chat: delivery.sessionId ?? chat,
      ...DELIVERY[delivery.state],
    })
  // Only a run that went well sets `lastRunAt`, so a later start is still at work or went wrong.
  // One that found its computer off is in `missedRunAt` too.
  else if (fired > ran && fired - missed > FRESH_MS)
    runs.push({
      at: fired,
      chat,
      ...(busy || now - fired < FRESH_MS
        ? { state: 'running' }
        : {
            state: 'failed',
            code: routine.heartbeatOutcome === 'failed' ? 'check_failed' : 'failed',
          }),
    })
  if (missed) runs.push({ at: missed, state: 'missed', chat })
  if (ran) runs.push({ at: ran, state: 'done', chat })

  runs.sort((a, b) => b.at - a.at)

  return runs[0]
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** Today in the phone's zone, each part by time. The now-line goes between the two. */
export function timeline(
  routines: readonly AgentTrigger[],
  conversations: readonly AgentConversation[],
  now: number,
): { past: PastRun[]; coming: ComingRun[] } {
  const rows = byId(conversations)
  const today = (at: number) => midnight(at) === midnight(now)
  const past: PastRun[] = []
  const coming: ComingRun[] = []

  for (const routine of routines) {
    // A webhook waits for someone else; it has no time of day.
    if (routine.triggerType === 'webhook') continue
    const row = {
      routineId: routine.id,
      title: routine.name,
      bot: botRef(rows, routine.targetSessionId),
      chat: routine.targetSessionId,
      canManage: routine.canManage ?? false,
    }

    const chat = rows.get(routine.targetSessionId ?? '')
    const run = lastRun(routine, chat !== undefined && isRunning(chat), now)
    const ranToday = run && today(run.at) ? run : undefined

    if (!routine.enabled) {
      // A one-time or a finished loop is over, not paused: there is nothing left to change.
      const spent = Boolean(routine.onceAt) && Date.parse(routine.onceAt ?? '') < now

      if (!spent && !routine.loopProgress?.reason) coming.push({ ...row, paused: true })
      else if (ranToday) past.push({ ...row, ...ranToday, canManage: false })
      continue
    }
    const next = routine.nextRunAt ? Date.parse(routine.nextRunAt) : undefined

    if (ranToday) past.push({ ...row, ...ranToday })
    if (next !== undefined && today(next)) coming.push({ ...row, at: next, paused: false })
  }
  past.sort((a, b) => a.at - b.at)
  coming.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))

  return { past, coming }
}
