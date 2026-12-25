const SECOND = 1000
const HOUR = 3_600_000
const PROBE_STEP = 12 * HOUR

const formatters = new Map<string, Intl.DateTimeFormat>()

function offsetFormatter(timeZone: string) {
  const cached = formatters.get(timeZone)

  if (cached) return cached
  const created = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })

  formatters.set(timeZone, created)

  return created
}

/** Matches server `isValidTimeZone` in `apps/server/src/lib/cron.ts`. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    offsetFormatter(timeZone).format(0)

    return true
  } catch {
    return false
  }
}

export function utcOffsetMs(utcMs: number, timeZone: string): number {
  if (timeZone === 'UTC') return 0
  const parts = offsetFormatter(timeZone).formatToParts(utcMs)
  const num = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)

  return (
    Date.UTC(
      num('year'),
      num('month') - 1,
      num('day'),
      num('hour') % 24,
      num('minute'),
      num('second'),
    ) -
    Math.floor(utcMs / SECOND) * SECOND
  )
}

function findTransition(start: number, end: number, startOffset: number, timeZone: string): number {
  let lo = start
  let hi = end

  while (hi - lo > SECOND) {
    const mid = lo + Math.floor((hi - lo) / 2)

    if (utcOffsetMs(mid, timeZone) === startOffset) lo = mid
    else hi = mid
  }
  const snapped = Math.ceil(lo / SECOND) * SECOND

  return utcOffsetMs(snapped, timeZone) === startOffset ? snapped + SECOND : snapped
}

/** Exact UTC timestamps in `(start, end)` where `timeZone`'s UTC offset changes. */
export function findTransitions(start: number, end: number, timeZone: string): number[] {
  if (timeZone === 'UTC' || end <= start) return []
  const last = end - 1
  const transitions: number[] = []
  let prev = start
  let prevOffset = utcOffsetMs(prev, timeZone)

  while (prev < last) {
    const next = Math.min(prev + PROBE_STEP, last)

    if (utcOffsetMs(next, timeZone) !== prevOffset) {
      const at = findTransition(prev, next, prevOffset, timeZone)

      if (at > start && at < end) transitions.push(at)
      prev = at
      prevOffset = utcOffsetMs(at, timeZone)
    } else prev = next
  }

  return transitions
}

/** Merged padding windows around each UTC-offset transition inside `(now, end)`. */
export function transitionWindows(
  transitions: number[],
  now: number,
  end: number,
  timeZone: string,
) {
  const windows: [number, number][] = []

  for (const at of transitions) {
    const delta = Math.abs(utcOffsetMs(at, timeZone) - utcOffsetMs(at - SECOND, timeZone))
    const pad = Math.max(delta, HOUR) + HOUR
    const start = Math.max(now, at - pad)
    const finish = Math.min(end, at + pad)
    const prev = windows.at(-1)

    if (prev && start <= prev[1]) prev[1] = Math.max(prev[1], finish)
    else windows.push([start, finish])
  }

  return windows
}
