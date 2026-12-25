import assert from 'node:assert/strict'
import { test } from 'node:test'

import cronParser from 'cron-parser'

import { cronTimesInRange } from './cronTimes.ts'
import { nextRuns, periodUse } from './impact.ts'

const MINUTE = 60_000
const cron = (expression: string, timeZone: string) =>
  ({ kind: 'cron', expression, timeZone }) as const

function referenceCronTimes(expression: string, timeZone: string, start: number, finish: number) {
  const interval = cronParser.parseExpression(expression, {
    currentDate: new Date(start),
    endDate: new Date(finish),
    tz: timeZone,
  })
  const out: number[] = []

  try {
    for (;;) {
      const at = interval.next().getTime()

      if (at >= finish) break
      out.push(at)
    }
  } catch {
    // End of range.
  }

  return out
}

test('spring-forward DST keeps real UTC totals and matches server cron occurrences', () => {
  const ny = 'America/New_York'
  // Spring-forward jump from 02:00 EST to 03:00 EDT: a 23-hour day.
  const dayStart = Date.parse('2026-03-08T05:00:00Z')
  const dayEnd = Date.parse('2026-03-09T04:00:00Z')

  assert.deepEqual(
    nextRuns(cron('0 9 * * *', ny), Date.parse('2026-03-07T00:00:00Z'), MINUTE).map((d) =>
      d.toISOString(),
    ),
    ['2026-03-07T14:00:00.000Z', '2026-03-08T13:00:00.000Z', '2026-03-09T13:00:00.000Z'],
  )
  // Non-existent 02:30 matches server cron-parser (fires at 03:30 EDT on spring day).
  assert.deepEqual(
    nextRuns(cron('30 2 * * *', ny), Date.parse('2026-03-07T00:00:00Z'), MINUTE).map((d) =>
      d.toISOString(),
    ),
    ['2026-03-07T07:30:00.000Z', '2026-03-08T07:30:00.000Z', '2026-03-09T06:30:00.000Z'],
  )
  assert.deepEqual(
    cronTimesInRange('0 * * * *', ny, dayStart, dayEnd),
    referenceCronTimes('0 * * * *', ny, dayStart, dayEnd),
  )
  assert.deepEqual(periodUse(cron('0 * * * *', ny), dayStart, dayEnd, MINUTE), {
    runs: 22,
    seconds: 22 * 180,
  })
  // Every-minute schedule over 23 real hours never exceeds real elapsed time.
  assert.deepEqual(periodUse(cron('* * * * *', ny), dayStart, dayEnd, 5 * MINUTE), {
    runs: 23 * 60 - 1,
    seconds: 23 * 3600 - 60,
  })
  // 02:00 and 03:00 collapse to a single fire at 07:00Z on spring-forward day.
  assert.deepEqual(
    cronTimesInRange('0 2,3 * * *', ny, dayStart, dayEnd),
    referenceCronTimes('0 2,3 * * *', ny, dayStart, dayEnd),
  )
  // 01:00 EST (06:00Z) and 03:00 EDT (07:00Z) are 60 real minutes apart, so 60m+2m overlaps.
  assert.deepEqual(periodUse(cron('0 1,3 * * *', ny), dayStart, dayEnd, 60 * MINUTE), {
    runs: 2,
    seconds: 122 * 60,
  })
})

test('fall-back DST counts repeated real hours and handles periods inside the fold', () => {
  const ny = 'America/New_York'
  // Fall-back fold from 02:00 EDT to 01:00 EST: a 25-hour day.
  const dayStart = Date.parse('2026-11-01T04:00:00Z')
  const dayEnd = Date.parse('2026-11-02T05:00:00Z')

  assert.deepEqual(
    nextRuns(cron('0 9 * * *', ny), Date.parse('2026-10-31T00:00:00Z'), MINUTE).map((d) =>
      d.toISOString(),
    ),
    ['2026-10-31T13:00:00.000Z', '2026-11-01T14:00:00.000Z', '2026-11-02T14:00:00.000Z'],
  )
  // Specific hour 01:30 fires once on fall-back day (first 01:30 EDT = 05:30Z).
  assert.deepEqual(
    nextRuns(cron('30 1 * * *', ny), Date.parse('2026-10-31T00:00:00Z'), MINUTE).map((d) =>
      d.toISOString(),
    ),
    ['2026-10-31T05:30:00.000Z', '2026-11-01T05:30:00.000Z', '2026-11-02T06:30:00.000Z'],
  )
  assert.deepEqual(
    cronTimesInRange('0 * * * *', ny, dayStart, dayEnd),
    referenceCronTimes('0 * * * *', ny, dayStart, dayEnd),
  )
  assert.deepEqual(periodUse(cron('0 * * * *', ny), dayStart, dayEnd, MINUTE), {
    runs: 24,
    seconds: 24 * 180,
  })
  assert.deepEqual(periodUse(cron('* * * * *', ny), dayStart, dayEnd, 5 * MINUTE), {
    runs: 25 * 60 - 1,
    seconds: 25 * 3600 - 60,
  })
  // 01:15 EDT -> 01:15 EST: 1 real hour where local wall clock is identical at both ends.
  assert.deepEqual(
    periodUse(
      cron('0 * * * *', ny),
      Date.parse('2026-11-01T05:15:00Z'),
      Date.parse('2026-11-01T06:15:00Z'),
      5 * MINUTE,
    ),
    { runs: 1, seconds: 420 },
  )
  // 01:30 EDT -> 01:15 EST: 45 real minutes where wall clock moves backwards.
  assert.deepEqual(
    periodUse(
      cron('0 * * * *', ny),
      Date.parse('2026-11-01T05:30:00Z'),
      Date.parse('2026-11-01T06:15:00Z'),
      20 * MINUTE,
    ),
    { runs: 1, seconds: 900 },
  )
  // 00:00 EDT -> 01:30 EST: 01:00 EDT (05:00Z) has 90 real minutes left, not 30.
  assert.deepEqual(
    periodUse(cron('0 1 * * *', ny), dayStart, Date.parse('2026-11-01T06:30:00Z'), 60 * MINUTE),
    { runs: 1, seconds: 3720 },
  )
})

test('30-minute DST transitions match server cron-parser', () => {
  const lh = 'Australia/Lord_Howe'

  assert.deepEqual(
    cronTimesInRange(
      '*/15 * * * *',
      lh,
      Date.parse('2026-10-03T15:00:00Z'),
      Date.parse('2026-10-03T16:30:00Z'),
    ),
    referenceCronTimes(
      '*/15 * * * *',
      lh,
      Date.parse('2026-10-03T15:00:00Z'),
      Date.parse('2026-10-03T16:30:00Z'),
    ),
  )
  assert.deepEqual(
    cronTimesInRange(
      '*/15 * * * *',
      lh,
      Date.parse('2026-04-04T14:15:00Z'),
      Date.parse('2026-04-04T16:00:00Z'),
    ),
    referenceCronTimes(
      '*/15 * * * *',
      lh,
      Date.parse('2026-04-04T14:15:00Z'),
      Date.parse('2026-04-04T16:00:00Z'),
    ),
  )
})
