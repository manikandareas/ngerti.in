import cronParser from 'cron-parser'

import { findTransitions, isValidTimeZone, transitionWindows, utcOffsetMs } from './zoneOffset.ts'

const MINUTE = 60_000
const DAY = 24 * 3_600_000
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** Matches server `isValidCronExpression`: classic 5-field form only. */
export function isFiveFieldCron(expression: string): boolean {
  return expression.trim().split(/\s+/).length === 5
}

function parseDowLast(dayOfWeek: readonly (number | string)[]): Set<number> | undefined {
  const dowLast = new Set<number>()

  for (const value of dayOfWeek) {
    if (typeof value !== 'string' || !value.includes('L')) continue
    const weekday = Number.parseInt(value.slice(0, 1), 10)

    if (Number.isNaN(weekday)) return
    dowLast.add(weekday % 7)
  }

  return dowLast
}

function parseFields(expression: string, timeZone: string) {
  const trimmed = expression.trim()

  if (!isFiveFieldCron(trimmed) || !isValidTimeZone(timeZone)) return
  try {
    const { minute, hour, dayOfMonth, month, dayOfWeek } = cronParser.parseExpression(trimmed, {
      tz: timeZone,
    }).fields
    const rawDow = dayOfWeek as readonly (number | string)[]
    const dowLast = parseDowLast(rawDow)

    if (!dowLast) return
    const dowField = trimmed.split(/\s+/)[4] ?? ''
    const hash = dowField.indexOf('#')

    return {
      hours: [...new Set(hour)].sort((a, b) => a - b),
      minutes: [...new Set(minute)].sort((a, b) => a - b),
      months: new Set<number>(month),
      domValues: new Set<number>(dayOfMonth.filter((v) => typeof v === 'number')),
      domLength: dayOfMonth.length,
      hasDomL: dayOfMonth.includes('L'),
      dowValues: new Set(
        rawDow.filter((v): v is number => typeof v === 'number').map((v) => v % 7),
      ),
      dowLast,
      isDowWildcard: dayOfWeek.length === 8,
      nthDayOfWeek: hash >= 0 ? Number(dowField.slice(hash + 1)) : 0,
      allHours: hour.length === 24,
    }
  } catch {
    return
  }
}

type ParsedCron = NonNullable<ReturnType<typeof parseFields>>
type Bounds = readonly [lo: number, loInclusive: boolean, hi: number, hiInclusive: boolean]

function matchesDate(day: number, parsed: ParsedCron): boolean {
  const date = new Date(day)
  const mon = date.getUTCMonth() + 1

  if (!parsed.months.has(mon)) return false
  const dom = date.getUTCDate()
  const dow = date.getUTCDay()
  const monthDays = new Date(Date.UTC(date.getUTCFullYear(), mon, 0)).getUTCDate()
  const domMatch = parsed.domValues.has(dom) || (parsed.hasDomL && dom === monthDays)
  const dowMatch = parsed.dowValues.has(dow) || (parsed.dowLast.has(dow) && dom + 7 > monthDays)
  const isDomWildcard = parsed.domLength >= (DAYS_IN_MONTH[mon - 1] ?? 31)
  const dayMatch =
    isDomWildcard || parsed.isDowWildcard
      ? (isDomWildcard || domMatch) && (parsed.isDowWildcard || dowMatch)
      : domMatch || dowMatch

  if (!dayMatch) return false

  return parsed.nthDayOfWeek === 0 || Math.floor((dom - 1) / 7) + 1 === parsed.nthDayOfWeek
}

function expandDay(
  day: number,
  parsed: ParsedCron,
  offsetMs: number,
  bounds: Bounds,
  out: number[],
) {
  const [lo, loInc, hi, hiInc] = bounds

  for (const h of parsed.hours) {
    for (const m of parsed.minutes) {
      const utcAt = day + (h * 60 + m) * MINUTE - offsetMs

      if ((loInc ? utcAt >= lo : utcAt > lo) && (hiInc ? utcAt <= hi : utcAt < hi)) out.push(utcAt)
    }
  }
}

function expandSegment(parsed: ParsedCron, timeZone: string, bounds: Bounds, out: number[]) {
  const offsetMs = utcOffsetMs(bounds[0], timeZone)
  const wallHi = bounds[2] + offsetMs

  for (let day = Math.floor((bounds[0] + offsetMs) / DAY) * DAY; day <= wallHi; day += DAY)
    if (matchesDate(day, parsed)) expandDay(day, parsed, offsetMs, bounds, out)
}

function expandWindow(
  expression: string,
  timeZone: string,
  start: number,
  end: number,
  out: number[],
) {
  const interval = cronParser.parseExpression(expression, {
    currentDate: new Date(start),
    endDate: new Date(end),
    tz: timeZone,
  })

  try {
    for (;;) {
      const at = interval.next().getTime()

      if (at >= end) break
      out.push(at)
    }
  } catch {
    // Normal exit past endDate.
  }
}

/** Up to `count` fire times in `(now, until)`. Undefined when invalid by server rules. */
export function nextCronTimes(
  expression: string,
  timeZone: string,
  now: number,
  count: number,
  until?: number,
): Date[] | undefined {
  const trimmed = expression.trim()

  if (!isFiveFieldCron(trimmed) || !isValidTimeZone(timeZone)) return
  try {
    const interval = cronParser.parseExpression(trimmed, {
      currentDate: new Date(now),
      tz: timeZone,
    })
    const first = interval.next().toDate()

    if (count <= 0 || (until !== undefined && first.getTime() >= until)) return []
    const runs = [first]

    while (runs.length < count) {
      const next = interval.next().toDate()

      if (until !== undefined && next.getTime() >= until) break
      runs.push(next)
    }

    return runs
  } catch {
    return
  }
}

/** Real UTC fire timestamps of a valid 5-field cron in `(now, end)`. */
export function cronTimesInRange(expression: string, timeZone: string, now: number, end: number) {
  const parsed = parseFields(expression, timeZone)

  if (!parsed || end <= now) return []
  const transitions = findTransitions(now, end, timeZone)
  const times: number[] = []
  let cursor = now
  let inc = false

  if (!transitions.length || parsed.allHours) {
    for (const at of transitions) {
      expandSegment(parsed, timeZone, [cursor, inc, at, false], times)
      cursor = at
      inc = true
    }
    expandSegment(parsed, timeZone, [cursor, inc, end, false], times)

    return times
  }
  const trimmed = expression.trim()

  for (const [winStart, winEnd] of transitionWindows(transitions, now, end, timeZone)) {
    if (winStart > cursor) expandSegment(parsed, timeZone, [cursor, inc, winStart, true], times)
    expandWindow(trimmed, timeZone, winStart, winEnd, times)
    cursor = winEnd
    inc = true
  }
  if (cursor < end) expandSegment(parsed, timeZone, [cursor, inc, end, false], times)

  return times
}
