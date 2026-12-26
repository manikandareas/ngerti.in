import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'

import { polarEnvironment } from '@/config/polar'

import { nextMonth } from './eligibility'

test('production rejects a missing, invalid or sandbox catalog and separates receipts', () => {
  const sandbox = polarEnvironment(false)

  for (const product of [undefined, 'invalid', sandbox.product, sandbox.product.toUpperCase()])
    expect(polarEnvironment(true, product).validCatalog).toBe(false)
  const live = polarEnvironment(true, randomUUID())

  expect(live.validCatalog).toBe(true)
  expect(live.api).toBe('https://api.polar.sh')
  expect(live.origin).toBe('https://polar.sh')
  expect(live.accounts).not.toBe(sandbox.accounts)
  expect(live.events).not.toBe(sandbox.events)
  expect(live.actor).not.toBe(sandbox.actor)
})

test.each([
  ['2026-12-31', '2027-01-31'],
  ['2027-01-31', '2027-02-28'],
  ['2028-01-30', '2028-02-29'],
])('checkout coverage for %s runs through %s', (from, to) => {
  expect(nextMonth(new Date(`${from}T12:30:00Z`)).toISOString()).toBe(`${to}T12:30:00.000Z`)
})
