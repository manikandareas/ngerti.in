import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { openIncident } from '@/lib/cloud-admin/incidents'
import { GLOBAL } from '@/lib/cloud-admin/policy'
import { stale } from '@/lib/entitlements/scope'
import { activeRun } from '@/lib/metering/runs'

import { contain, recordObservation } from './commands'
import { generationOf } from './progress'
import { belongs, bounded, opaque, qualified, sleeping, workspace } from './supplier'

import type { Machine } from './instabox'
import type { Fleet } from './supplier'
import type { Allocation } from '@/lib/billing/records'

function unmatched(source: string) {
  return cloudTransaction((tx) =>
    openIncident(tx, { teamId: GLOBAL, userId: GLOBAL }, digest('inventory', source), {
      kind: 'unmatched_machine',
    }),
  )
}

async function unexpectedRun(fleet: Fleet, machine: Allocation, remote: Machine) {
  await contain(machine, 'unexpected_running')
  await fleet.host.revoke(machine)
  // Quarantine is the durable intent. No customer interval is opened.
  const key = digest(machine._id, 'contain', remote.runStartedAt, remote.autoSuspendedAt)

  if (!remote.operationId) await fleet.api.act(remote.id, 'stop', key)
}

async function inspect(fleet: Fleet, machine: Allocation, remote: Machine) {
  if (!belongs(fleet, machine, remote)) {
    await contain(machine, 'unmatched_machine')

    return false
  }
  await recordObservation(machine, remote)
  if (
    machine.state === 'provisioning' ||
    machine.state === 'unknown' ||
    machine.state === 'pausing'
  )
    return true
  if (machine.desired !== 'running') {
    if (!sleeping(remote) && remote.state !== 'deleting' && remote.state !== 'deleted') {
      await unexpectedRun(fleet, machine, remote)

      return false
    }

    return true
  }
  if (
    !qualified(fleet, machine, remote) ||
    !bounded(machine, remote) ||
    remote.state !== 'running' ||
    !remote.runtime.ready
  ) {
    await contain(machine, 'state_mismatch')

    return false
  }

  return true
}

// A list is evidence of drift, never proof that an ambiguous create failed.
// No action may be taken on an unidentified machine, even with a familiar name.
export async function reconcileInventory(fleet: Fleet) {
  const org = await workspace(fleet)
  const inventory = await fleet.api.list()
  const live = await cloudStore().allocations.find({ live: true, workspace: org.id }).toArray()
  const remaining = new Map(live.map((row) => [row._id, row]))
  const byTag = new Map(live.map((row) => [opaque(row), row]))
  let clean = true

  for (const remote of inventory) {
    if (remote.state === 'deleted') continue
    const machine =
      live.find((row) => row.machineId === remote.id) ??
      byTag.get(remote.metadata?.allocation ?? '')

    if (!machine || !remaining.delete(machine._id)) {
      await unmatched(remote.id)
      clean = false
    } else if (!(await inspect(fleet, machine, remote))) clean = false
  }
  for (const machine of remaining.values()) {
    if (
      !machine.machineId ||
      ['provisioning', 'cleanup_pending', 'unknown'].includes(machine.state)
    )
      continue
    await contain(machine, 'missing_machine')
    clean = false
  }

  return (await checkSnapshots(fleet, org.id, live)) && clean
}

async function checkSnapshots(fleet: Fleet, workspaceId: string, live: Allocation[]) {
  let clean = true
  const snapshots = await fleet.api.snapshots()

  for (const snap of snapshots) {
    if (snap.id === fleet.profile.snapshot && snap.orgId === workspaceId) continue
    if (snap.orgId !== workspaceId || !live.some((row) => row.machineId === snap.sourceMachineId)) {
      await unmatched(snap.id)
      clean = false
    }
  }

  return clean
}

async function prepareLease(machine: Allocation) {
  return cloudTransaction(async (tx) => {
    const { allocations, runs } = cloudStore()
    const opts = { session: tx.session }
    const row = await runs.findOne({ ...generationOf(machine), state: 'active' }, opts)

    if (!row) return
    const { run } = await activeRun(tx, { ...row, runId: row._id })
    const seconds = Math.min(60, Math.floor((run.cutoff.getTime() - tx.now.getTime()) / 1000) - 1)

    if (seconds < 30) return
    const expires = new Date(tx.now.getTime() + seconds * 1000)
    const id = digest(machine.supplierKey, run._id, expires)
    const changed = await allocations.updateOne(
      {
        _id: machine._id,
        generation: machine.generation,
        desired: 'running',
        state: 'running',
        leaseRequest: { $exists: false },
      },
      { $set: { leaseRequest: { id, expires } } },
      opts,
    )

    if (changed.modifiedCount) return { seconds, expires, id }
  })
}

async function renew(fleet: Fleet, machine: Allocation) {
  const id = machine.machineId

  if (!id) throw stale()
  const leaseId = digest('activity', machine.supplierKey)
  const filter = { _id: machine._id, generation: machine.generation }

  if (machine.state === 'ready') {
    if (!machine.leaseUntil) return
    await fleet.api.lease(id, leaseId, digest(leaseId, machine.leaseUntil, 'end'), 0)
    await cloudStore().allocations.updateOne(filter, { $unset: { leaseUntil: '' } })

    return
  }
  if (machine.leaseUntil && machine.leaseUntil.getTime() > Date.now() + 30_000) return
  if (machine.leaseRequest) {
    if (machine.leaseRequest.expires > new Date()) return
    throw stale()
  }
  const remote = await fleet.api.read(id)

  if (
    remote.state !== 'running' ||
    remote.desiredState !== 'running' ||
    !qualified(fleet, machine, remote) ||
    !bounded(machine, remote)
  )
    throw stale()
  const request = await prepareLease(machine)

  if (!request) return
  await fleet.api.lease(id, leaseId, request.id, request.seconds)
  await cloudStore().allocations.updateOne(
    { ...filter, 'leaseRequest.id': request.id },
    {
      $unset: { leaseRequest: '' },
      $set: { leaseUntil: request.expires },
    },
  )
}

export async function maintainLeases(fleet: Fleet) {
  const live = cloudStore().allocations.find({
    live: true,
    desired: 'running',
    workspace: fleet.profile.workspace,
    $or: [{ state: 'running' }, { state: 'ready', leaseUntil: { $exists: true } }],
  })

  for await (const machine of live) {
    try {
      await renew(fleet, machine)
    } catch {
      await contain(machine, 'lease_expired')
    }
  }
}
