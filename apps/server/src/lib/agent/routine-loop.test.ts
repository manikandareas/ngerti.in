import { expect, test } from 'bun:test'

import { advanceRoutineLoop } from './routine-loop'

const settledAt = new Date('2026-01-01T00:00:10Z')
const schedule = { intervalSeconds: 2, selfPaced: { maxIntervalSeconds: 5 } }

test('Loop waits from settlement, caps backoff and resets on a different reading', () => {
  const input = { schedule, settledAt, dispatched: true, result: { reading: 1 } }
  const first = advanceRoutineLoop(input)
  const second = advanceRoutineLoop({ ...input, previous: first.pacing })
  const third = advanceRoutineLoop({ ...input, previous: second.pacing })
  const failed = advanceRoutineLoop({ ...input, previous: third.pacing, result: undefined })
  const changed = advanceRoutineLoop({ ...input, previous: failed.pacing, result: { reading: 2 } })

  expect([first, second, third, failed, changed].map(({ pacing }) => pacing?.delaySeconds)).toEqual(
    [2, 4, 5, 5, 2],
  )
  expect(third.nextAt.toISOString()).toBe('2026-01-01T00:00:15.000Z')
})

test('Loop distinguishes run limit, verified condition and resumable safety limit', () => {
  const input = { schedule, settledAt, dispatched: true, progress: { runs: 99, budgetUsed: 99 } }

  expect(advanceRoutineLoop({ ...input, dispatched: false }).progress.runs).toBe(99)
  expect(advanceRoutineLoop({ ...input, condition: 'mismatch' }).progress.reason).toBe(
    'safety_limit',
  )
  expect(
    advanceRoutineLoop({ ...input, schedule: { ...schedule, maxRuns: 100 } }).progress.reason,
  ).toBe('run_limit')
  expect(advanceRoutineLoop({ ...input, condition: 'matched' }).progress.reason).toBe(
    'condition_met',
  )
})
