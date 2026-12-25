import { checkInTimes } from './checkIns.ts'
import { cronTimesInRange, nextCronTimes } from './cronTimes.ts'

import type { CheckInHours } from './checkIns.ts'
import type { AgentTrigger } from '../../api/agent-trigger-types'

const MINUTE = 60_000

/** Disclosed idle time after an unattended run, before the computer pauses. */
export const IDLE_MS = 2 * MINUTE

export type RoutineSchedule =
  | { kind: 'cron'; expression: string; timeZone: string; offsetMs?: number; expiresAt?: number }
  | { kind: 'once'; at: number; expiresAt?: number }
  | {
      kind: 'repeat'
      every: number
      first?: number
      hours?: CheckInHours
      /** A Loop waits its interval after each run ends. */
      afterRun?: boolean
      maxRuns?: number
      expiresAt?: number
    }
  | { kind: 'webhook' }

function parseTimestamp(value: string | null | undefined): number | undefined {
  if (!value) return
  const parsed = Date.parse(value)

  return Number.isFinite(parsed) ? parsed : undefined
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isValidRepeat(schedule: Extract<RoutineSchedule, { kind: 'repeat' }>): boolean {
  return (
    isPositiveNumber(schedule.every) &&
    (schedule.maxRuns === undefined ||
      (typeof schedule.maxRuns === 'number' &&
        (!Number.isFinite(schedule.maxRuns) || schedule.maxRuns >= 0)))
  )
}

/** False when a draft or stored schedule cannot be evaluated by server rules. */
export function isValidSchedule(schedule: RoutineSchedule): boolean {
  switch (schedule.kind) {
    case 'webhook':
      return true
    case 'once':
      return typeof schedule.at === 'number' && Number.isFinite(schedule.at)
    case 'cron':
      return nextCronTimes(schedule.expression, schedule.timeZone, 0, 1) !== undefined
    case 'repeat':
      return isValidRepeat(schedule)
  }
}

function heartbeatSchedule(
  trigger: AgentTrigger,
  first: { first?: number },
  expiry: { expiresAt?: number },
  hours?: CheckInHours,
): RoutineSchedule | undefined {
  const seconds = trigger.heartbeatIntervalSeconds

  if (!isPositiveNumber(seconds)) return

  return {
    kind: 'repeat',
    every: seconds * 1000,
    ...first,
    ...expiry,
    ...(trigger.proactive && hours ? { hours } : {}),
  }
}

function loopSchedule(
  trigger: AgentTrigger,
  first: { first?: number },
  expiry: { expiresAt?: number },
): RoutineSchedule | undefined {
  const { loopSchedule: loop, loopProgress: progress } = trigger

  if (!loop) return
  const seconds = trigger.loopDelaySeconds ?? loop.intervalSeconds

  if (!isPositiveNumber(seconds)) return
  const remaining =
    loop.maxRuns !== undefined ? Math.max(0, loop.maxRuns - (progress?.runs ?? 0)) : undefined

  if (remaining === 0) return

  return {
    kind: 'repeat',
    every: seconds * 1000,
    afterRun: true,
    ...first,
    ...(remaining !== undefined ? { maxRuns: remaining } : {}),
    ...expiry,
  }
}

function cronSchedule(
  trigger: AgentTrigger,
  expiry: { expiresAt?: number },
): RoutineSchedule | undefined {
  const expression = trigger.cronExpression?.trim()
  const next = trigger.enabled ? parseTimestamp(trigger.nextRunAt) : undefined
  const offsetMs = next === undefined ? 0 : next % MINUTE

  return expression
    ? {
        kind: 'cron',
        expression,
        timeZone: trigger.timeZone ?? 'UTC',
        ...(offsetMs ? { offsetMs } : {}),
        ...expiry,
      }
    : undefined
}

/** Undefined when a finished or unknown Routine has nothing left to schedule. */
export function triggerSchedule(
  trigger: AgentTrigger,
  hours?: CheckInHours,
): RoutineSchedule | undefined {
  if (['condition_met', 'run_limit'].includes(trigger.loopProgress?.reason ?? '')) return
  if (trigger.triggerType === 'webhook') return { kind: 'webhook' }
  const expiresAt = parseTimestamp(trigger.expiresAt)
  const expiry = expiresAt !== undefined ? { expiresAt } : {}

  if (trigger.onceAt) {
    const at = parseTimestamp(trigger.onceAt)

    return at !== undefined ? { kind: 'once', at, ...expiry } : undefined
  }
  const firstAt = trigger.enabled ? parseTimestamp(trigger.nextRunAt) : undefined
  const first = firstAt !== undefined ? { first: firstAt } : {}

  switch (trigger.triggerType) {
    case 'cron':
      return cronSchedule(trigger, expiry)
    case 'heartbeat':
      return heartbeatSchedule(trigger, first, expiry, hours)
    case 'loop':
      return loopSchedule(trigger, first, expiry)
  }
}

function repeatTimes(
  schedule: Extract<RoutineSchedule, { kind: 'repeat' }>,
  now: number,
  runMs: number,
) {
  const step = schedule.every + (schedule.afterRun ? runMs : 0)
  const knownFirst =
    typeof schedule.first === 'number' && Number.isFinite(schedule.first)
      ? schedule.first
      : undefined
  const first = Math.max(knownFirst ?? (schedule.afterRun ? now : now + step), now)
  const limit =
    typeof schedule.maxRuns === 'number' && Number.isFinite(schedule.maxRuns)
      ? schedule.maxRuns
      : Infinity

  return { step, first, limit }
}

function nextScheduledTimes(schedule: Extract<RoutineSchedule, { kind: 'cron' }>, now: number) {
  const { offsetMs = 0, expiresAt, expression, timeZone } = schedule
  const until = expiresAt === undefined ? undefined : expiresAt - offsetMs
  const runs = nextCronTimes(expression, timeZone, now - offsetMs, 3, until) ?? []

  return offsetMs ? runs.map((at) => new Date(at.getTime() + offsetMs)) : runs
}

export function nextRuns(schedule: RoutineSchedule, now: number, runMs: number): Date[] {
  if (schedule.kind === 'webhook') return []
  if (schedule.kind === 'once') {
    if (typeof schedule.at !== 'number' || !Number.isFinite(schedule.at)) return []
    const beforeExpiry = schedule.expiresAt === undefined || schedule.at < schedule.expiresAt

    return schedule.at > now && beforeExpiry ? [new Date(schedule.at)] : []
  }
  if (schedule.kind === 'cron') return nextScheduledTimes(schedule, now)
  if (!isValidRepeat(schedule)) return []
  const { step, first, limit } = repeatTimes(schedule, now, runMs)
  const runs: Date[] = []
  const count = Math.min(3, limit)

  if (schedule.hours)
    return checkInTimes(schedule.hours, first, step, schedule.expiresAt ?? Infinity, count).map(
      (at) => new Date(at),
    )

  for (let i = 0; i < count; i++) {
    const at = first + i * step

    if (schedule.expiresAt !== undefined && at >= schedule.expiresAt) break
    runs.push(new Date(at))
  }

  return runs
}

/**
 * Runs and awake time before `end`. Overlapping runs and idle time share one
 * clock, so the total never exceeds the time that remains.
 */
export function periodUse(
  schedule: Exclude<RoutineSchedule, { kind: 'webhook' }>,
  now: number,
  end: number,
  runMs: number,
): { runs: number; seconds: number } {
  const awake = runMs + IDLE_MS
  const total = (runs: number, ms: number) => ({ runs, seconds: Math.round(ms / 1000) })

  if (end <= now) return total(0, 0)
  const fireEnd =
    schedule.expiresAt !== undefined && Number.isFinite(schedule.expiresAt)
      ? Math.min(end, schedule.expiresAt)
      : end

  if (schedule.kind === 'once') {
    if (typeof schedule.at !== 'number' || !Number.isFinite(schedule.at)) return total(0, 0)

    return schedule.at > now && schedule.at < fireEnd
      ? total(1, Math.min(awake, end - schedule.at))
      : total(0, 0)
  }
  if (schedule.kind === 'cron') {
    const { offsetMs = 0 } = schedule
    const times = cronTimesInRange(
      schedule.expression,
      schedule.timeZone,
      now - offsetMs,
      fireEnd - offsetMs,
    )

    return total(
      times.length,
      times.reduce((sum, at, i) => sum + Math.min(awake, (times[i + 1] ?? end - offsetMs) - at), 0),
    )
  }
  if (!isValidRepeat(schedule)) return total(0, 0)
  const { step, first, limit } = repeatTimes(schedule, now, runMs)

  if (schedule.hours) {
    const times = checkInTimes(schedule.hours, first, step, fireEnd, limit)

    return total(
      times.length,
      times.reduce((sum, at, i) => sum + Math.min(awake, (times[i + 1] ?? end) - at), 0),
    )
  }
  const runs = first < fireEnd ? Math.min(limit, Math.ceil((fireEnd - first) / step)) : 0

  if (!runs) return total(0, 0)
  const last = first + (runs - 1) * step

  return total(runs, (runs - 1) * Math.min(step, awake) + Math.min(awake, end - last))
}
