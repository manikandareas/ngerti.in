import { isValidTimeZone, utcOffsetMs } from './zoneOffset.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

export type CheckInHours = { from: number; until: number; timeZone: string }

function active(hour: number, { from, until }: CheckInHours) {
  return from < until ? hour >= from && hour < until : hour >= from || hour < until
}

/** A newly enabled check waits one full interval. Later openings align with the
 * owner's local hour, as in the scheduler's nextActiveSlot. Alert wakes and
 * manual checks are separate from the regular schedule. */
export function checkInTimes(
  hours: CheckInHours,
  first: number,
  step: number,
  end: number,
  limit: number,
) {
  const times: number[] = []

  if (!isValidTimeZone(hours.timeZone) || !Number.isFinite(first) || step < 60_000) return times
  let previous = first - step
  let at = first
  // An interval that always lands outside active hours may never have a slot.
  const horizon = Math.min(end, first + 2 * DAY * (limit + 1))

  while (at < horizon && times.length < limit) {
    const wall = at + utcOffsetMs(at, hours.timeZone)
    const hour = new Date(wall).getUTCHours()

    if (active(hour, hours)) {
      const opening = Math.floor(wall / HOUR) * HOUR - (wall - at)

      if (at !== first && hour === hours.from && opening > previous) at = opening
      times.push(at)
      previous = at
    }
    at += step
  }

  return times
}
