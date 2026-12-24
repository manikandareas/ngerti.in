import { expect, test } from 'bun:test'

import { flashTariff } from './journal'
import { readySeconds } from './observations'

test('ready time excludes boot, incomplete setup and supplier pause overrun', () => {
  const readyAt = new Date('2026-01-31T23:30:00Z')
  const cutoff = new Date('2026-02-01T00:00:00Z')
  const late = new Date('2026-02-01T00:01:45Z')
  const early = new Date('2026-01-31T23:32:03.999Z')

  expect(readySeconds({ cutoff }, late)).toBe(0)
  expect(readySeconds({ readyAt, cutoff }, late)).toBe(1800)
  expect(readySeconds({ readyAt, cutoff }, early)).toBe(123)
  expect(readySeconds({ readyAt, cutoff: early }, late)).toBe(123)
  expect(readySeconds({ readyAt: late, cutoff }, late)).toBe(0)
})

test('Flash v1 preserves exact integer units and rejects invalid token counts', () => {
  expect(flashTariff(1, 1, 1)).toBe(1506)
  expect(flashTariff(0, 128000, 16000)).toBe(57_600_000)
  for (const invalid of [-1, 1.2, NaN, Number.MAX_SAFE_INTEGER, Infinity])
    expect(() => flashTariff(0, invalid, 0)).toThrow()
})
