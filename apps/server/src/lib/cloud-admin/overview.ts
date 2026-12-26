import { ObjectId } from 'mongodb'

import { cloudStore } from '@/lib/billing/records'
import { users } from '@/lib/identity/shared'
import { FLEET_LIMIT } from '@/lib/metering/allocations'

import { fleetHealth } from './fleet'
import { adminStore } from './store'

import type { Overview } from './contract'
import type { Transaction } from '@/lib/billing/storage'

const DAY = 86400_000

export const reportingStart = (now: Date, days: number) =>
  new Date(Math.floor(now.getTime() / DAY) * DAY - (days - 1) * DAY)

const dateKey = (date: string) => ({ $dateToString: { date, format: '%Y-%m-%d', timezone: 'UTC' } })

type Count = { _id: string; count: number }

export async function overview(
  tx: Transaction,
  teamId: string | undefined,
  days: number,
  memberIds?: string[],
): Promise<Overview> {
  const { runs, allocations, holds, fleet, intervals } = cloudStore()
  const { incidents } = adminStore()
  const opts = { session: tx.session }
  const scope = teamId ? { teamId } : {}
  const start = reportingStart(tx.now, days)
  const recent = { $gte: start, $lte: tx.now }
  const signups = await users().countDocuments(
    {
      createdAt: recent,
      deletedAt: { $exists: false },
      ...(memberIds ? { _id: { $in: memberIds.map((id) => new ObjectId(id)) } } : {}),
    },
    opts,
  )
  const activeTeams = (await runs.distinct('teamId', { ...scope, startedAt: recent }, opts)).length
  const first = await runs
    .aggregate<{ count: number }>(
      [
        { $match: { ...scope, state: 'completed', completedAt: { $exists: true } } },
        { $group: { _id: { user: '$userId', team: '$teamId' }, first: { $min: '$completedAt' } } },
        { $match: { first: recent } },
        { $count: 'count' },
      ],
      opts,
    )
    .next()
  const completed = await runs
    .aggregate<Count>(
      [
        { $match: { ...scope, completedAt: recent, state: 'completed' } },
        { $group: { _id: dateKey('$completedAt'), count: { $sum: 1 } } },
      ],
      opts,
    )
    .toArray()
  const failed = await incidents
    .aggregate<Count>(
      [
        { $match: { ...scope, at: recent, kind: 'setup_failed' } },
        { $group: { _id: dateKey('$at'), count: { $sum: 1 } } },
      ],
      opts,
    )
    .toArray()
  const trend = Array.from({ length: days }, (_, i) => {
    const day = new Date(start.getTime() + i * DAY).toISOString().slice(0, 10)

    return {
      day,
      completed: completed.find((x) => x._id === day)?.count ?? 0,
      failed: failed.find((x) => x._id === day)?.count ?? 0,
    }
  })
  const usage = await measurements(tx, scope, recent)
  const health = await fleetHealth(tx, scope)
  const claimed = (await fleet.findOne({ _id: 'personal' }, opts))?.claimed ?? 0

  return {
    trend,
    signups,
    activeTeams,
    firstRuns: first?.count ?? 0,
    failed: failed.reduce((n, r) => n + r.count, 0),
    capacity: FLEET_LIMIT,
    claimed,
    unsettled: await holds.countDocuments(
      { ...scope, state: { $in: ['dispatching', 'pending', 'reserved'] } },
      opts,
    ),
    openCases: await incidents.countDocuments({ ...scope, state: { $ne: 'resolved' } }, opts),
    overdue: await intervals.countDocuments(
      { ...scope, open: true, cutoff: { $lte: tx.now } },
      opts,
    ),
    unmatched: await incidents.countDocuments(
      {
        ...scope,
        state: { $ne: 'resolved' },
        kind: { $in: ['supplier_unknown', 'unmatched_machine'] },
      },
      opts,
    ),
    retained: await allocations.countDocuments(
      { ...scope, live: true, diskId: { $exists: true } },
      opts,
    ),
    ...health,
    ...usage,
  }
}

async function measurements(
  tx: Transaction,
  scope: { teamId?: string },
  recent: { $gte: Date; $lte: Date },
) {
  const { intervals, holds, journal } = cloudStore()
  const opts = { session: tx.session }
  const usage = await journal
    .aggregate<{ used: number }>(
      [
        {
          $match: {
            ...scope,
            unit: 'ai_nano_usd',
            at: recent,
            kind: { $in: ['debit', 'reverse'] },
          },
        },
        {
          $group: {
            _id: null,
            used: {
              $sum: {
                $cond: [{ $eq: ['$kind', 'debit'] }, '$amount', { $multiply: [-1, '$amount'] }],
              },
            },
          },
        },
      ],
      opts,
    )
    .next()
  const ai = await holds
    .aggregate<{
      cost: number
      tokens: number
      last: Date
      priced: number
      counted: number
      total: number
    }>(
      [
        { $match: { ...scope, unit: 'ai_nano_usd', 'receipt.at': recent } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            cost: { $sum: '$receipt.supplierNanoUsd' },
            tokens: { $sum: '$receipt.tokens' },
            last: { $max: '$receipt.at' },
            priced: { $sum: { $cond: [{ $isNumber: '$receipt.supplierNanoUsd' }, 1, 0] } },
            counted: { $sum: { $cond: [{ $isNumber: '$receipt.tokens' }, 1, 0] } },
          },
        },
      ],
      opts,
    )
    .next()
  const times = await intervals
    .aggregate<{ trial: number; supplier: number }>(
      [
        { $match: { ...scope, open: false, stoppedAt: recent } },
        {
          $group: {
            _id: null,
            trial: { $sum: '$customerSeconds' },
            supplier: { $sum: '$supplierSeconds' },
          },
        },
      ],
      opts,
    )
    .next()

  return {
    used: usage?.used ?? 0,
    supplierNanoUsd: ai && ai.total === ai.priced ? ai.cost : null,
    tokens: ai && ai.total === ai.counted ? ai.tokens : null,
    trialSeconds: times?.trial ?? 0,
    supplierSeconds: times?.supplier ?? 0,
    lastReport: ai?.last.toISOString(),
  }
}
