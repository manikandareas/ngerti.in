import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'

import { projectComputer, summarizeFleet } from './fleet-project'
import { OUTBOX_KINDS } from './fleet-rules'
import { adminStore } from './store'

import type { FleetAllocation } from './fleet-rules'
import type { Computer, FleetSummary } from './fleet-types'
import type { Transaction } from '@/lib/billing/storage'

export async function fleetHealth(
  tx: Transaction,
  scope: { teamId?: string },
): Promise<FleetSummary> {
  const { allocations, events } = cloudStore()
  const opts = { session: tx.session }
  const machines: FleetAllocation[] = await allocations
    .find({ ...scope, live: true }, opts)
    .toArray()
  const pendingStopTargets = await events.distinct(
    'target',
    { ...scope, kind: { $in: ['stop', 'pause'] }, state: 'pending' },
    opts,
  )

  return summarizeFleet(tx.now, machines, pendingStopTargets)
}

async function loadMachine(tx: Transaction, m: FleetAllocation): Promise<Computer> {
  const { runs, intervals, holds, events } = cloudStore()
  const { drains, incidents } = adminStore()
  const opts = { session: tx.session }
  const base = { teamId: m.teamId, userId: m.userId, allocationId: m._id }
  const activeRun = await runs.findOne(
    { ...base, generation: m.generation, state: { $in: ['active', 'stop_requested'] } },
    opts,
  )
  const latestRun =
    activeRun ?? (await runs.findOne(base, { ...opts, sort: { startedAt: -1, expiresAt: -1 } }))
  const workers = [
    ...new Set(
      [activeRun?.worker, latestRun?.worker]
        .filter((w): w is string => Boolean(w))
        .map((w) => digest(w)),
    ),
  ]
  const drainedWorkers = workers.length
    ? new Set(
        (
          await drains
            .find({ _id: { $in: workers }, active: true }, { ...opts, projection: { _id: 1 } })
            .toArray()
        ).map((d) => d._id),
      )
    : new Set<string>()
  const recentIntervals = await intervals
    .find(base, opts)
    .sort({ requestedAt: -1 })
    .limit(5)
    .toArray()
  const holdIds = recentIntervals.map((row) => row.holdId)
  const relatedHolds = await holds
    .find(
      {
        teamId: m.teamId,
        userId: m.userId,
        $or: [
          ...(holdIds.length ? [{ _id: { $in: holdIds } }] : []),
          {
            unit: 'computer_seconds',
            generation: m.generation,
            state: { $in: ['pending', 'dispatching'] },
          },
        ],
      },
      opts,
    )
    .toArray()
  const holdsById = new Map(relatedHolds.map((h) => [h._id, h]))
  const pendingHolds = relatedHolds.filter(
    (h) => h.state === 'pending' || (h.state === 'dispatching' && h.deadline <= tx.now),
  )
  const outbox = await events
    .find(
      {
        teamId: m.teamId,
        userId: m.userId,
        kind: { $in: OUTBOX_KINDS },
        state: { $ne: 'done' },
        $or: [{ target: m._id }, ...(activeRun ? [{ target: activeRun._id }] : [])],
      },
      opts,
    )
    .sort({ at: -1 })
    .limit(10)
    .toArray()
  const openCases = await incidents
    .find({ teamId: m.teamId, allocationId: m._id, state: { $ne: 'resolved' } }, opts)
    .sort({ at: -1 })
    .limit(5)
    .toArray()

  return projectComputer({
    now: tx.now,
    allocation: m,
    activeRun,
    latestRun,
    drainedWorkers,
    recentIntervals,
    holdsById,
    pendingHolds,
    outbox,
    incidents: openCases,
  })
}

export async function fleet(tx: Transaction, teamId?: string): Promise<Computer[]> {
  const opts = { session: tx.session }
  const machines: FleetAllocation[] = await cloudStore()
    .allocations.find({ live: true, ...(teamId ? { teamId } : {}) }, opts)
    .sort({ lastObservedAt: -1 })
    .limit(50)
    .toArray()
  const result: Computer[] = []

  for (const m of machines) result.push(await loadMachine(tx, m))

  return result
}
