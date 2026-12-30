// Today's Routines on one line of time. The server keeps no log of runs, only the latest one of each.
import { botOf, byId, faceOf, isBot, isRunning } from '../chat/bots'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { Server } from '../../api/servers'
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
  scope?: Server
  schedule?: string
  checkIn?: boolean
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

/** Finished loops and elapsed or cancelled one-time runs cannot be turned back on. */
function resumable(routine: AgentTrigger, now: number) {
  const reason = routine.loopProgress?.reason

  if (reason === 'condition_met' || reason === 'run_limit') return false
  if (routine.projectPolicy?.continueAtReset) return false

  return !routine.onceAt || Date.parse(routine.onceAt) > now
}

function canRunForGroup(bot: AgentConversation, group: AgentConversation) {
  if (!isBot(bot) || bot.archivedAt || bot.teamId !== group.teamId) return false

  return group.owner && bot.owner ? group.owner.id === bot.owner.id : group.isOwner && bot.isOwner
}

/** Match the server's current group executor, keeping the group as the destination chat. */
export function routineBot(
  rows: ReadonlyMap<string, AgentConversation>,
  { targetSessionId, groupRoutineExecutor: executor }: AgentTrigger,
): BotRef | undefined {
  if (!executor) return botRef(rows, targetSessionId)
  const group = rows.get(targetSessionId ?? '')

  if (!group?.group || group.kind !== 'channel' || group.archivedAt || !group.teamId)
    return undefined
  const members = new Set(group.agentSessionIds)
  const candidates = executor === 'auto' ? [group.leadAgentSessionId, ...members] : [executor]

  for (const id of candidates) {
    if (!id || !members.has(id)) continue
    const bot = rows.get(id)

    if (bot && canRunForGroup(bot, group)) return botRef(rows, id)
  }

  return undefined
}

/** A group has no runtime of its own. A direct Task keeps its own run state. */
function executionSession(routine: AgentTrigger, bot?: BotRef) {
  return (routine.groupRoutineExecutor ? bot?.id : routine.targetSessionId) ?? ''
}

function nextTime(routine: AgentTrigger) {
  // A one-time listing keeps the original due date while a delivery waits for quota.
  return Date.parse(routine.projectDelivery?.resetAt ?? routine.nextRunAt ?? '')
}

export function scheduleOf(routine: AgentTrigger) {
  const at = nextTime(routine)
  const zone = routine.timeZone
  const short =
    zone &&
    (
      {
        'Asia/Jakarta': 'WIB',
        'Asia/Pontianak': 'WIB',
        'Asia/Makassar': 'WITA',
        'Asia/Jayapura': 'WIT',
      } as Record<string, string>
    )[zone]
  let next = ''

  if (routine.enabled && Number.isFinite(at)) {
    try {
      next = new Intl.DateTimeFormat(undefined, {
        timeZone: zone,
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(at)
    } catch {
      next = new Date(at).toISOString()

      return next
    }
  }
  const seconds = routine.heartbeatIntervalSeconds ?? routine.loopSchedule?.intervalSeconds

  const description = routine.scheduleDescription

  return [
    (zone ? description?.replace(zone, '').trim() : description) ||
      routine.cronExpression ||
      (seconds ? `${seconds / 60} min` : undefined),
    next,
    short ?? zone,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Today in the phone's zone, each part by time. The now-line goes between the two. */
export function timeline(
  routines: readonly AgentTrigger[],
  conversations: readonly AgentConversation[],
  now: number,
  scope?: Server,
  all = false,
): { past: PastRun[]; coming: ComingRun[] } {
  const rows = byId(conversations)
  const today = (at: number) => midnight(at) === midnight(now)
  const past: PastRun[] = []
  const coming: ComingRun[] = []

  for (const routine of routines) {
    // A webhook waits for someone else; it has no time of day.
    if (!all && routine.triggerType === 'webhook') continue
    const bot = routineBot(rows, routine)
    const row = {
      scope,
      routineId: routine.id,
      ...(all && {
        schedule:
          scheduleOf(routine) || (routine.triggerType === 'webhook' ? 'Webhook' : undefined),
        checkIn: !!routine.proactive,
      }),
      title: routine.name,
      bot,
      chat: routine.targetSessionId,
      canManage: routine.canManage ?? false,
    }

    const chat = rows.get(executionSession(routine, bot))
    const run = lastRun(routine, chat !== undefined && isRunning(chat), now)
    const ranToday = run && today(run.at) ? run : undefined

    if (!routine.enabled) {
      if (resumable(routine, now)) coming.push({ ...row, paused: true })
      else if (ranToday) past.push({ ...row, ...ranToday, canManage: false })
      continue
    }
    const next = nextTime(routine)

    if (ranToday) past.push({ ...row, ...ranToday })
    if (all || (next > now && today(next)))
      coming.push({ ...row, at: Number.isFinite(next) ? next : undefined, paused: false })
  }
  past.sort((a, b) => a.at - b.at)
  coming.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))

  return { past, coming }
}
