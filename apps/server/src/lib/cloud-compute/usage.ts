import { cloudStore } from '@/lib/billing/records'
import { logEvent } from '@/lib/observability'

import type { Fleet } from './supplier'
import type { Allocation } from '@/lib/billing/records'

const DAY = 86_400_000

// Supplier quantities can arrive after a pause or deletion. They are a separate
// observation at list prices, never a debit or a reason to reopen a settled hold.
export async function observeUsage(fleet: Fleet, machine: Allocation) {
  const { machineId, _id, generation } = machine

  if (!machineId || machine.workspace !== fleet.profile.workspace) return
  const { allocations, intervals } = cloudStore()
  const first = await intervals.findOne(
    { allocationId: _id },
    { sort: { requestedAt: 1 }, projection: { requestedAt: 1 } },
  )
  const through = new Date()

  if (!first || first.requestedAt >= through) return
  const from = new Date(Math.max(first.requestedAt.getTime(), through.getTime() - 365 * DAY))
  const row = await fleet.api.usage(machineId, { from, through })

  if (row?.id !== machineId || row.free) return
  const {
    runningSeconds,
    vcpuSeconds,
    memGiBSeconds,
    diskGiBSeconds,
    egressBytes,
    computeUSD,
    diskUSD,
    egressUSD,
  } = row
  const supplierUsage = {
    from,
    through,
    runningSeconds,
    vcpuSeconds,
    memGiBSeconds,
    diskGiBSeconds,
    egressBytes,
    computeUSD,
    diskUSD,
    egressUSD,
  }

  await allocations.updateOne(
    {
      _id,
      generation,
      machineId,
      $or: [{ 'supplierUsage.through': { $lt: through } }, { supplierUsage: { $exists: false } }],
    },
    { $set: { supplierUsage } },
  )
}

export async function refreshUsage(fleet: Fleet) {
  const recent = new Date(Date.now() - 2 * DAY)
  const cursor = cloudStore().allocations.find({
    workspace: fleet.profile.workspace,
    machineId: { $exists: true },
    version: { $exists: true },
    $or: [{ live: true }, { state: 'deleted', lastObservedAt: { $gte: recent } }],
  })

  for await (const machine of cursor) {
    try {
      await observeUsage(fleet, machine)
    } catch {
      logEvent('warn', 'cloud.supplier_usage_unavailable', { generation: machine.generation })
    }
  }
}
