import assert from 'node:assert/strict'
import { test } from 'node:test'

import { en } from './copy.en.ts'
import { id } from './copy.id.ts'
import { isValidSchedule, nextRuns, periodUse, triggerSchedule } from './impact.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types'

const SECOND = 1000
const MINUTE = 60_000
const HOUR = 3_600_000
const now = Date.parse('2026-06-01T00:00:00Z')
const end = now + 30 * 1440 * MINUTE
const cron = (expression: string, timeZone = 'UTC', expiresAt?: number) =>
  ({
    kind: 'cron',
    expression,
    timeZone,
    ...(expiresAt !== undefined ? { expiresAt } : {}),
  }) as const
const names = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort()
const hours = (n: number) => n * 3600

test('a paused check-in respects local openings and counts only awake intervals', () => {
  const check = triggerSchedule(
    {
      proactive: {},
      triggerType: 'heartbeat',
      heartbeatIntervalSeconds: 3600,
      enabled: false,
    } as AgentTrigger,
    { from: 8, until: 21, timeZone: 'Asia/Makassar' },
  )

  if (check?.kind !== 'repeat') throw new Error('No check-in schedule')
  const night = Date.parse('2026-12-24T15:40:00Z')

  assert.deepEqual(
    nextRuns(check, night, MINUTE).map(Number),
    [0, 1, 2].map((h) => Date.UTC(2026, 11, 25, h)),
  )
  assert.deepEqual(periodUse(check, night, night + 24 * HOUR, 5 * MINUTE), {
    runs: 13,
    seconds: 13 * 420,
  })
  const opening = Date.parse('2026-12-25T00:10:00Z')

  assert.deepEqual(
    nextRuns({ ...check, every: 15 * MINUTE }, opening, MINUTE).map(Number),
    [15, 30, 45].map((m) => opening + m * MINUTE),
  )
})

test('wrapped check-in hours follow real UTC steps across the repeated hour', () => {
  const schedule = {
    kind: 'repeat',
    every: HOUR,
    hours: { from: 22, until: 6, timeZone: 'America/New_York' },
  } as const
  const start = Date.parse('2026-11-01T00:15:00Z')

  assert.deepEqual(periodUse(schedule, start, start + 14 * HOUR, MINUTE), {
    runs: 9,
    seconds: 9 * 180,
  })
  assert.deepEqual(
    nextRuns(schedule, start, MINUTE).map(Number),
    [2, 3, 4].map((h) => Date.UTC(2026, 10, 1, h)),
  )
})

test('a stored cron includes its scheduled second near period and expiry cutoffs', () => {
  const saved = triggerSchedule({
    triggerType: 'cron',
    cronExpression: '0 * * * *',
    enabled: true,
    nextRunAt: '2026-06-01T00:00:37Z',
  } as AgentTrigger)

  assert(saved?.kind === 'cron')
  assert.equal(nextRuns(saved, now, MINUTE)[0]?.getTime(), now + 37 * SECOND)
  assert.deepEqual(periodUse(saved, now, now + 37 * SECOND, MINUTE), { runs: 0, seconds: 0 })
  assert.deepEqual(periodUse(saved, now, now + MINUTE, MINUTE), { runs: 1, seconds: 23 })
  assert.deepEqual(nextRuns({ ...saved, expiresAt: now + 37 * SECOND }, now, MINUTE), [])
})

test('a one-minute hourly check includes two idle minutes after every run', () => {
  const every = { kind: 'repeat', every: 60 * MINUTE, first: now } as const

  assert.deepEqual(periodUse(every, now, end, MINUTE), { runs: 720, seconds: hours(36) })
  assert.deepEqual(periodUse(cron('30 * * * *'), now, end, MINUTE), {
    runs: 720,
    seconds: hours(36),
  })
})

test('overlapping runs and trailing idle share one clock and clip at period end', () => {
  assert.equal(periodUse(cron('* * * * *'), now, end, 5 * MINUTE).seconds, 30 * 86400 - 60)
  assert.equal(
    periodUse({ kind: 'repeat', every: MINUTE, first: now }, now, end, 5 * MINUTE).seconds,
    30 * 86400,
  )
  // Loop with 1m delay after 5m run: 2m idle overlaps next run at t+6m, clipped at t+10m.
  const tightLoop = { kind: 'repeat', every: MINUTE, afterRun: true, maxRuns: 2 } as const

  assert.deepEqual(periodUse(tightLoop, now, now + 10 * MINUTE, 5 * MINUTE), {
    runs: 2,
    seconds: 600,
  })
  // Run starting 90s before period end keeps 60s run + 30s idle before period end.
  assert.deepEqual(
    periodUse({ kind: 'once', at: now + 30 * SECOND }, now, now + 120 * SECOND, MINUTE),
    { runs: 1, seconds: 90 },
  )
})

test('short periods and exact boundaries clip only the final run', () => {
  // Two hourly runs in 61 minutes: 3m for the first, 1m clipped for the second = 4m (240s).
  const hourly = { kind: 'repeat', every: HOUR, first: now } as const

  assert.deepEqual(periodUse(hourly, now, now + 61 * MINUTE, MINUTE), { runs: 2, seconds: 240 })
  assert.deepEqual(periodUse(hourly, now, now + 45 * SECOND, MINUTE), { runs: 1, seconds: 45 })
  assert.deepEqual(periodUse(hourly, now, now, MINUTE), { runs: 0, seconds: 0 })
  assert.deepEqual(periodUse(hourly, now, now - 1, MINUTE), { runs: 0, seconds: 0 })
  // Sub-second boundaries include a cron fire strictly inside (now, end) and exclude exact ends.
  const nine = Date.parse('2026-06-01T09:00:00.000Z')

  assert.deepEqual(periodUse(cron('0 9 * * *'), nine - 500, nine + 500, MINUTE), {
    runs: 1,
    seconds: 1,
  })
  assert.deepEqual(periodUse(cron('0 9 * * *'), nine - MINUTE, nine, MINUTE), {
    runs: 0,
    seconds: 0,
  })
  assert.deepEqual(periodUse(cron('0 9 * * *'), nine, nine + HOUR, MINUTE), {
    runs: 0,
    seconds: 0,
  })
})

test('runs follow the chosen timezone, weekdays, cron day rules and 5-field validation', () => {
  const zone = 'Asia/Jakarta'

  assert.deepEqual(
    nextRuns(cron('0 9 * * 1-5', zone), now, MINUTE).map((run) => run.toISOString()),
    ['2026-06-01T02:00:00.000Z', '2026-06-02T02:00:00.000Z', '2026-06-03T02:00:00.000Z'],
  )
  assert.equal(periodUse(cron('0 9 * * 1-5', zone), now, end, MINUTE).runs, 22)
  assert.equal(periodUse(cron('0 9 * * 7'), now, end, MINUTE).runs, 4)
  assert.equal(periodUse(cron('0 9 15 * 1'), now, end, MINUTE).runs, 5)
  assert.equal(periodUse(cron('0 9 L * *'), now, end, MINUTE).runs, 1)
  assert.equal(periodUse(cron('0 9 ? * 1'), now, end, MINUTE).runs, 5)
  assert.equal(periodUse(cron('0 9 * * 5L'), now, end, MINUTE).runs, 1)
  assert.equal(periodUse(cron('0 9 * * 1#2'), now, end, MINUTE).runs, 1)
  assert.equal(periodUse(cron('0,0 9,9 * * *'), now, end, MINUTE).runs, 30)

  for (const bad of ['', '*', '0 9 * *', '0 0 9 * * *', '@daily', '0 9 31 2 *', '0 9 * * L']) {
    assert.equal(isValidSchedule(cron(bad)), false, bad)
    assert.deepEqual(nextRuns(cron(bad), now, MINUTE), [], bad)
  }
  assert.equal(isValidSchedule(cron('0 9 * * *', 'Not/A_Zone')), false)
  assert.equal(isValidSchedule({ kind: 'once', at: Number.NaN }), false)
  assert.equal(isValidSchedule({ kind: 'repeat', every: 0 }), false)
})

test('one-time, limited, disabled, expired and unknown schedules follow server rules', () => {
  assert.deepEqual(periodUse({ kind: 'once', at: end + 1 }, now, end, MINUTE), {
    runs: 0,
    seconds: 0,
  })
  assert.deepEqual(periodUse({ kind: 'once', at: end }, now, end, MINUTE), { runs: 0, seconds: 0 })
  assert.deepEqual(periodUse({ kind: 'once', at: now }, now, end, MINUTE), { runs: 0, seconds: 0 })
  assert.deepEqual(periodUse({ kind: 'once', at: now + 1 }, now, end, MINUTE), {
    runs: 1,
    seconds: 180,
  })
  const loop = { kind: 'repeat', every: 10 * MINUTE, afterRun: true, maxRuns: 2 } as const

  assert.equal(nextRuns(loop, now, 5 * MINUTE)[1]?.getTime(), now + 15 * MINUTE)
  assert.equal(nextRuns(loop, now, 5 * MINUTE).length, 2)
  assert.deepEqual(periodUse(loop, now, end, 5 * MINUTE), { runs: 2, seconds: 840 })

  const base = { triggerType: 'cron', cronExpression: '0 9 * * *', enabled: false } as AgentTrigger

  assert.deepEqual(triggerSchedule(base), cron('0 9 * * *'))
  assert.deepEqual(
    triggerSchedule({
      ...base,
      triggerType: 'heartbeat',
      heartbeatIntervalSeconds: 300,
      nextRunAt: '2026-06-01T00:01:00Z',
    }),
    { kind: 'repeat', every: 300_000 },
  )
  assert.deepEqual(
    triggerSchedule({
      ...base,
      enabled: true,
      triggerType: 'heartbeat',
      heartbeatIntervalSeconds: 300,
      nextRunAt: '2026-06-01T00:01:00Z',
    }),
    { kind: 'repeat', every: 300_000, first: Date.parse('2026-06-01T00:01:00Z') },
  )
  assert.deepEqual(
    triggerSchedule({
      ...base,
      triggerType: 'loop',
      loopSchedule: { intervalSeconds: 60 },
      loopProgress: { runs: 100, reason: 'safety_limit' },
    }),
    { kind: 'repeat', every: 60_000, afterRun: true },
  )
  assert.equal(
    triggerSchedule({
      ...base,
      triggerType: 'loop',
      loopProgress: { runs: 1, reason: 'run_limit' },
    }),
    undefined,
  )
  assert.equal(triggerSchedule({ ...base, cronExpression: '' }), undefined)
  assert.equal(triggerSchedule({ ...base, onceAt: 'not-a-date' }), undefined)
  assert.equal(triggerSchedule({ ...base, triggerType: 'heartbeat' }), undefined)
  assert.equal(
    triggerSchedule({ ...base, triggerType: 'unknown' as AgentTrigger['triggerType'] }),
    undefined,
  )
  assert.deepEqual(triggerSchedule({ ...base, triggerType: 'webhook' }), { kind: 'webhook' })

  // Expiry stops new fires at expiresAt while letting an already-started run finish before end.
  const exp = now + 2 * HOUR + MINUTE

  assert.equal(nextRuns(cron('0 * * * *', 'UTC', exp), now, MINUTE).length, 2)
  assert.deepEqual(periodUse(cron('0 * * * *', 'UTC', exp), now, end, MINUTE), {
    runs: 2,
    seconds: 360,
  })
})

test('Indonesian copy keeps every placeholder', () => {
  for (const key of Object.keys(en) as (keyof typeof en)[])
    assert.deepEqual(names(id[key]), names(en[key]), key)
})
