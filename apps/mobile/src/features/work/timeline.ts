// Today's Routines on one line of time. The server keeps no log of runs, only the latest one of each.
import { botOf, byId, faceOf } from '../chat/bots'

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
  state: 'done' | 'failed' | 'missed' | 'running'
  code?: 'failed' | 'blocked' | 'waiting' | 'check_failed'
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
  waiting: { state: 'failed', code: 'waiting' },
} as const

/** The latest thing that happened to it, of what the listing tells. */
function lastRun(routine: AgentTrigger, now: number): Run | undefined {
  const { projectDelivery: delivery, missedRunAt, lastRunAt, lastFiredAt } = routine
  const chat = routine.targetSessionId
  const runs: Run[] = []

  if (routine.loopInProgress || routine.proactive?.checkState === 'checking')
    return { at: lastFiredAt ? Date.parse(lastFiredAt) : now, state: 'running', chat }
  // Before `lastRunAt`, so it wins a tie: it says more about the same run.
  if (delivery)
    runs.push({
      at: Date.parse(delivery.at),
      chat: delivery.sessionId ?? chat,
      ...DELIVERY[delivery.state],
    })
  if (missedRunAt) runs.push({ at: Date.parse(missedRunAt), state: 'missed', chat })
  if (lastRunAt)
    runs.push({
      at: Date.parse(lastRunAt),
      chat,
      ...(routine.heartbeatOutcome === 'failed'
        ? { state: 'failed', code: 'check_failed' }
        : { state: 'done' }),
    })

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

    if (!routine.enabled) {
      // A one-time or a finished loop is over, not paused.
      const spent = Boolean(routine.onceAt) && Date.parse(routine.onceAt ?? '') < now
      const over = spent || Boolean(routine.loopProgress?.reason)

      if (!over) coming.push({ ...row, paused: true })
      continue
    }
    const run = lastRun(routine, now)
    const next = routine.nextRunAt ? Date.parse(routine.nextRunAt) : undefined

    if (run && today(run.at)) past.push({ ...row, ...run })
    if (next !== undefined && today(next)) coming.push({ ...row, at: next, paused: false })
  }
  past.sort((a, b) => a.at - b.at)
  coming.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))

  return { past, coming }
}
