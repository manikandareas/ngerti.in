import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { stale } from '@/lib/entitlements/scope'
import { abortManagedRun } from '@/lib/managed-ai/turn'
import { confirmDeleted, confirmPaused } from '@/lib/metering/observations'
import { pauseAllocation } from '@/lib/metering/stop'
import { logEvent } from '@/lib/observability'

import { markStep, recordObservation, recordOrder } from './commands'
import { SupplierError } from './instabox'
import { belongs, proof, sleeping, workspace } from './supplier'
import { observeUsage } from './usage'

import type { Job } from './commands'
import type { Event } from '@/lib/billing/records'

// Stop intent is not a native stop receipt. Until there is a definitive
// acknowledgment, keep the interval fenced and contain the entire host.
export async function requestStop(event: Event) {
  const run = await cloudStore().runs.findOne({
    _id: event.target,
    generation: event.generation,
    state: 'stop_requested',
  })

  if (!run) return
  abortManagedRun(run._id)
  await cloudTransaction(async (tx) => {
    const machine = await cloudStore().allocations.findOne(
      {
        _id: run.allocationId,
        generation: run.generation,
        live: true,
        state: 'running',
        desired: 'running',
      },
      { session: tx.session },
    )

    if (machine) await pauseAllocation(tx, machine, event.at)
  })
}

async function verifiedRemote(job: Job) {
  const { machine, fleet } = job

  if (!machine.machineId || machine.workspace !== fleet.profile.workspace) throw stale()
  const remote = await fleet.api.read(machine.machineId)

  if (!belongs(fleet, machine, remote)) throw stale()
  await recordObservation(machine, remote)

  return remote
}

async function observedEffect(job: Job) {
  const { event, fleet, machine } = job

  if (!event.providerOperationId) return
  const op = await fleet.api.operation(event.providerOperationId)

  if (op.machineId !== machine.machineId || op.type !== event.providerAction) throw stale()
  if (op.state === 'failed') {
    // This is the only case in which a fresh effect key may be issued.
    await cloudStore().events.updateOne(
      { _id: event._id, providerOperationId: op.id, state: { $ne: 'done' } },
      {
        $unset: { providerOperationId: '', providerAction: '', providerStep: '' },
        $inc: { effectRevision: 1 },
      },
    )
    throw stale()
  }

  return op.state
}

async function effect(job: Job, action: 'stop' | 'delete' | 'suspend') {
  const { event, fleet, machine, command } = job

  if (!machine.machineId) throw stale()
  if (!event.providerAction)
    await markStep(job, { providerAction: action, providerStep: 'prepared' })
  if (event.providerAction !== action || event.providerOperationId) throw stale()
  const key = digest(command.supplierKey, action, event.effectRevision ?? 0)

  await recordOrder(job, await fleet.api.act(machine.machineId, action, key))
}

async function usage(job: Job) {
  try {
    await observeUsage(job.fleet, job.machine)
  } catch {
    logEvent('warn', 'cloud.supplier_usage_unavailable', { generation: job.machine.generation })
  }
}

export async function pauseHost(job: Job) {
  const { machine, fleet, event, command } = job

  await fleet.host.revoke(machine)
  const remote = await verifiedRemote(job)

  if (sleeping(remote)) {
    // InstaBox uploads disk changes in the background after compute has stopped.
    await confirmPaused(
      command,
      proof(machine, remote, event.providerOperationId ?? digest(event._id, 'stopped')),
    )
    await usage(job)

    return
  }
  const current = await observedEffect(job)

  if (current === 'queued' || current === 'running') return
  if (current === 'succeeded') throw stale()
  if (remote.operationId) return
  const action =
    event.providerAction === 'stop' || remote.autoSuspendedAt || remote.state === 'error'
      ? 'stop'
      : 'suspend'

  return effect(job, action)
}

async function ownedSnapshots(job: Job) {
  const { fleet, machine } = job
  const snapshots = await fleet.api.snapshots()
  const ids = snapshots
    .filter((s) => s.orgId === machine.workspace && s.sourceMachineId === machine.machineId)
    .map((s) => s.id)

  if (ids.includes(fleet.profile.snapshot) || ids.includes(machine.template)) throw stale()

  return ids
}

async function deleteSnapshots(job: Job) {
  const { fleet, event } = job
  const current = await ownedSnapshots(job)
  const saved = new Set(event.snapshotIds)

  for (const id of current) saved.add(id)
  if (saved.size !== event.snapshotIds?.length) await markStep(job, { snapshotIds: [...saved] })
  for (const id of current) {
    await fleet.api.removeSnapshot(id, digest(event._id, id))
  }
  if ((await ownedSnapshots(job)).length) throw stale()
}

async function inventoryAbsent(job: Job) {
  const { machine, fleet } = job
  const inventory = await fleet.api.list()

  return !inventory.some(
    (remote) => remote.id === machine.machineId || belongs(fleet, machine, remote),
  )
}

async function deletionTarget(job: Job) {
  try {
    return await verifiedRemote(job)
  } catch (error) {
    if (error instanceof SupplierError && error.status === 404 && (await inventoryAbsent(job)))
      return null
    throw error
  }
}

export async function removeHost(job: Job) {
  const { fleet, machine, event, command } = job
  const { machineId, diskId, workspace: org } = machine

  if (!machineId || !diskId || org !== fleet.profile.workspace) throw stale()
  await workspace(fleet)
  await fleet.host.revoke(machine)
  const remote = await deletionTarget(job)

  if (remote && remote.state !== 'deleted') {
    const current = await observedEffect(job)

    if (current === 'queued' || current === 'running' || remote.state === 'deleting') return
    if (!sleeping(remote) || current === 'succeeded') throw stale()
    if (!event.snapshotIds) await markStep(job, { snapshotIds: await ownedSnapshots(job) })

    return effect(job, 'delete')
  }
  if (!(await inventoryAbsent(job))) throw stale()
  await deleteSnapshots(job)
  await usage(job)
  await fleet.host.revoke(machine, true)
  await confirmDeleted(command, {
    machineId,
    diskId,
    workspace: org,
    observedAt: new Date(),
    snapshotsDeleted: true,
    reference: event.providerOperationId ?? digest(event._id, 'deleted'),
  })
}
