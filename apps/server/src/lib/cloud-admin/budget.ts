import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { AppError } from '@/lib/errors'
import { CREDIT } from '@/lib/metering/journal'
import { founderTrial, waitlist } from '@/lib/waitlist-store'

import { estimateComputerCostNanoUsd } from './fleet-rules'
import { openIncident } from './incidents'
import { GLOBAL } from './policy'

import type { Budget, BudgetLine } from './contract'
import type { Transaction } from '@/lib/billing/storage'

// Planning rates in plans/ngertiin-cloud.md. A fixed Pro minimum covers the
// ten synthetic 20 GiB disks. Transfer, lag and cleanup need explicit reserves.
// None of these estimates are invoices, customer charges or processor events.
const MINIMUM = 20_000_000_000
const CENT = 10_000_000

function line(cost: number, reserve = 0, cap?: number): BudgetLine {
  const ceiling = cap === undefined ? null : cap * CENT
  const reserved = reserve * CENT
  const committed = cost + reserved

  return {
    ceiling,
    reserved,
    committed,
    remaining: ceiling === null ? null : Math.max(0, ceiling - committed),
  }
}

function status(now: Date, start: Date, end: Date, lines: BudgetLine[]): Budget['status'] {
  if (!config.cloud.budget) return 'unconfigured'
  if (now < start || now >= end) return 'outside_window'
  const reached = (percent: number) =>
    lines.some((b) => b.ceiling !== null && 100 * b.committed >= b.ceiling * percent)

  if (reached(95)) return 'stopped'

  return reached(80) ? 'warning' : 'active'
}

// Reserve the full grant once, including held and unused units. A correction
// can fund more usage but cannot erase previously incurred supplier costs.
export async function projectBudget(
  tx: Transaction,
  extra = { ai: 0, seconds: 0 },
): Promise<Budget> {
  const cfg = config.cloud.budget
  const year = tx.now.getUTCFullYear()
  const month = tx.now.getUTCMonth()
  const start = cfg ? new Date(cfg.start) : new Date(Date.UTC(year, month, 1))
  const end = cfg ? new Date(cfg.end) : new Date(Date.UTC(year, month + 1, 1))
  const { buckets, intervals, holds, periods } = cloudStore()
  const opts = { session: tx.session }
  // Binding the first workspace replaces this reservation with grant buckets in one transaction.
  const pending = await waitlist().countDocuments(
    {
      'invitation.trialApproval': { $exists: true },
      'invitation.expiresAt': { $gt: tx.now },
      'invitation.revokedAt': { $exists: false },
      'invitation.teamId': { $exists: false },
    },
    opts,
  )
  const active = await periods.distinct('_id', { start: { $lt: end }, end: { $gt: start } }, opts)
  const committed = await buckets
    .aggregate<{ _id: string; amount: number }>(
      [
        { $match: { periodId: { $in: active } } },
        { $group: { _id: '$unit', amount: { $sum: { $add: ['$included', '$reversed'] } } } },
      ],
      opts,
    )
    .toArray()
  const amount = (unit: string) => committed.find((x) => x._id === unit)?.amount ?? 0
  const inWindow = { $gte: start, $lt: end }
  const overhead = await intervals
    .aggregate<{ seconds: number }>(
      [
        { $match: { open: false, stoppedAt: inWindow } },
        {
          $group: {
            _id: null,
            seconds: {
              $sum: { $max: [0, { $subtract: ['$supplierSeconds', '$customerSeconds'] }] },
            },
          },
        },
      ],
      opts,
    )
    .next()
  const excess = await holds
    .aggregate<{ amount: number }>(
      [
        {
          $match: {
            unit: 'ai_nano_usd',
            'receipt.at': inWindow,
            'receipt.supplierNanoUsd': { $exists: true },
          },
        },
        {
          $group: {
            _id: null,
            amount: {
              $sum: { $max: [0, { $subtract: ['$receipt.supplierNanoUsd', '$charged'] }] },
            },
          },
        },
      ],
      opts,
    )
    .next()
  const ai = line(
    amount('ai_nano_usd') +
      pending * founderTrial.credits * CREDIT +
      extra.ai +
      (excess?.amount ?? 0),
    cfg?.aiReserveCents,
    cfg?.aiCents,
  )
  const seconds =
    amount('computer_seconds') +
    pending * founderTrial.seconds +
    extra.seconds +
    (overhead?.seconds ?? 0)
  const listCost = estimateComputerCostNanoUsd(seconds)
  const computer = line(Math.max(MINIMUM, listCost), cfg?.computerReserveCents, cfg?.computerCents)

  // The prepaid usage limit is independent of the total plan cost. The same
  // cleanup reserve must fit both limits, without adding them together.
  const computerUsage = cfg?.computerUsageCents
    ? line(listCost, cfg.computerReserveCents, cfg.computerUsageCents)
    : undefined

  return {
    ai,
    computer,
    computerUsage,
    minimum: MINIMUM,
    listCost,
    unusedMinimum: Math.max(0, MINIMUM - listCost),
    start: start.toISOString(),
    end: end.toISOString(),
    status: status(
      tx.now,
      start,
      end,
      computerUsage ? [ai, computer, computerUsage] : [ai, computer],
    ),
  }
}

export async function recordBudget(tx: Transaction, snapshot?: Budget) {
  if (!config.cloud.budget) return
  const b = snapshot ?? (await projectBudget(tx))

  if (b.status === 'active' || b.status === 'unconfigured') return
  await openIncident(tx, { teamId: GLOBAL, userId: GLOBAL }, `${b.start}-${b.end}`, {
    kind: b.status === 'warning' ? 'budget_warning' : 'budget_stop',
  })
}

type Grant = { credits: number; seconds: number; start: Date; end: Date }
const over = () =>
  new AppError(403, 'budget_exhausted', 'Review the pilot window and available budget')

// Run after taking the global admission fence, shared with all grant writers.
export async function requireBudget(tx: Transaction, grant?: Grant) {
  if (!config.cloud.budget) {
    if (!config.cloud.fixtures) throw over()

    return
  }
  const current = await projectBudget(tx)

  if (current.status === 'stopped' || current.status === 'outside_window') throw over()
  if (!grant) return
  if (grant.start < new Date(current.start) || grant.end > new Date(current.end)) throw over()
  const next = await projectBudget(tx, { ai: grant.credits * CREDIT, seconds: grant.seconds })

  const lines = [next.ai, next.computer]

  if (next.computerUsage) lines.push(next.computerUsage)
  if (lines.some((b) => b.ceiling === null || b.committed > b.ceiling)) throw over()
  await recordBudget(tx, next)
}
