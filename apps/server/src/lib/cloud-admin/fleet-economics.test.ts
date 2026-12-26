import { expect, test } from 'bun:test'

import { estimateComputerCostNanoUsd } from './fleet-rules'

// Frozen V11 assumptions in plans/ngertiin-cloud.md. These compare proposals
// for full-use Personal seats with zero transfer. They cannot change a grant.
const USD = 1_000_000_000
const diskHour = 110_000 // nano-USD per additional GiB-hour
const rupiah = (nanoUsd: number) => Math.round((nanoUsd * 19_000) / USD)

function forecast(seats: number) {
  const revenue = seats * 149_000
  const compute = estimateComputerCostNanoUsd(seats * 60 * 3600)
  const disk = (pool: number) => Math.max(0, seats * 20 - pool) * 730 * diskHour
  const pro = Math.max(20 * USD, compute + disk(200))
  const builder = Math.max(100 * USD, compute + disk(1024))
  const supplier = rupiah(Math.min(pro, builder))
  const ai = rupiah(seats * 1_500_000_000)
  const payment = Math.round(revenue * 0.05)
  const reserve = Math.round(revenue * 0.05)
  const remaining = revenue - supplier - ai - payment - reserve - 400_000 - 100_000

  return {
    revenue,
    compute: rupiah(compute),
    pro,
    builder,
    supplier,
    ai,
    payment,
    reserve,
    remaining,
  }
}

test('V11: one supplier minimum per workspace and the full 20-seat split', () => {
  expect(forecast(10)).toMatchObject({ pro: 20 * USD, remaining: 176_000 })
  const base = forecast(20)

  expect(base).toMatchObject({
    revenue: 2_980_000,
    pro: 36_460_000_000,
    compute: 387_600,
    supplier: 692_740,
    ai: 570_000,
    payment: 149_000,
    reserve: 149_000,
    remaining: 919_260,
  })
  expect((base.supplier - base.compute) / 20).toBe(15_257)
  expect(base.remaining / 20).toBe(45_963)
})

test('V11: Builder first wins at 45 seats and retains sub-cent precision at 100', () => {
  for (let seats = 1; seats <= 44; seats++) {
    const { pro, builder } = forecast(seats)

    expect(pro).toBeLessThanOrEqual(builder)
  }
  expect(forecast(44).pro).toBe(99_484_000_000)
  expect(forecast(45)).toMatchObject({ pro: 102_110_000_000, builder: 100 * USD })
  expect(forecast(100)).toMatchObject({
    builder: 180_372_800_000,
    supplier: 3_427_083,
    remaining: 6_632_917,
  })
})

test('V11: retained disks and setup are incremental to the 20-seat base', () => {
  const base = forecast(20)
  const disks = rupiah(4 * 20 * 720 * diskHour)
  const setup = rupiah(estimateComputerCostNanoUsd(60 * 3600))
  const support = (20 * 15 * 60_000) / 60
  const reduction = Math.round(base.revenue * 0.1)

  expect([disks, setup, support, reduction]).toEqual([120_384, 19_380, 300_000, 298_000])
  expect(base.remaining - disks - setup - support - reduction).toBe(181_496)
})
