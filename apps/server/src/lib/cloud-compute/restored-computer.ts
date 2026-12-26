import { z } from 'zod'

import { config } from '@/config'
import { mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { reconciled } from '@/lib/cloud-admin/containment'
import { objectId, reference as supportReference } from '@/lib/cloud-admin/contract'
import { currentMember, sameSeat, stale } from '@/lib/entitlements/scope'

import { revokeExports } from './exit/store'
import { PILOT_SIZE } from './instabox'
import { id } from './instabox-schema'
import { confirmRestoredDisk } from './restore-disk'
import { opaque, qualified, workspace } from './supplier'

import type { Fleet } from './supplier'

const receipt = z
  .object({
    teamId: objectId,
    allocationId: z.string().uuid(),
    generation: z.number().int().positive().safe(),
    operationId: id,
    snapshotId: id,
    snapshotSeq: z.number().int().positive().safe(),
    reference: supportReference,
  })
  .strict()

// Offline observation only. The supplier restore has already happened. Keep
// quarantine in place until the owner separately reconciles and releases it.
export async function recordRestoredComputer(fleet: Fleet, input: unknown) {
  if (!config.cloud.stopped || config.cloud.provisioning || config.cloud.managedAI)
    throw new Error('Restore requires all execution gates closed')
  const { teamId, allocationId, generation, operationId, snapshotId, snapshotSeq, reference } =
    receipt.parse(input)
  const { allocations, intervals, runs } = cloudStore()
  const scope = {
    _id: allocationId,
    teamId,
    generation,
    live: true,
    state: 'paused' as const,
    desired: 'paused' as const,
    workspace: fleet.profile.workspace,
    template: fleet.profile.snapshot,
    cleanupAfter: { $exists: false },
    quarantinedAt: { $exists: true },
  }
  const machine = await allocations.findOne(scope)

  if (
    !machine?.machineId ||
    !machine.diskId ||
    !machine.quarantinedAt ||
    snapshotId === machine.template
  )
    throw stale()
  await workspace(fleet, 'dedicated')
  const remote = await confirmRestoredDisk(
    fleet.api,
    {
      machineId: machine.machineId,
      workspace: machine.workspace,
      templateDigest: fleet.profile.templateDigest,
      tag: 'allocation',
      allocation: opaque(machine),
      snapshotId,
      snapshotSeq,
      spec: PILOT_SIZE,
    },
    operationId,
  )
  const restoredDisk = { generation, operationId, snapshotId, snapshotSeq, confirmedAt: new Date() }

  if (!qualified(fleet, { ...machine, restoredDisk }, remote)) throw stale()

  return mutate(
    { teamId, actorId: 'cloud-recovery', key: operationId, reason: reference },
    'confirm_disk_restore',
    [allocationId, generation, snapshotId, snapshotSeq, machine.diskId],
    async (tx) => {
      const opts = { session: tx.session }
      const { seat } = await currentMember(tx, machine, true)

      if (
        !sameSeat(machine, seat) ||
        (await intervals.findOne({ allocationId, open: true }, opts)) ||
        (await runs.findOne({ allocationId, state: { $in: ['active', 'stop_requested'] } }, opts))
      )
        throw stale()
      await reconciled(tx, teamId, machine.userId)
      const updated = await allocations.updateOne(
        {
          ...scope,
          ...seat,
          quarantinedAt: machine.quarantinedAt,
          diskId: machine.diskId,
          machineId: machine.machineId,
          'restoredDisk.generation': { $ne: generation },
        },
        {
          $set: {
            restoredDisk,
            observedState: 'stopped',
            lastObservedAt: restoredDisk.confirmedAt,
            issue: 'restored_state',
          },
        },
        opts,
      )

      if (!updated.modifiedCount) throw stale()
      await revokeExports(tx, seat)

      return { id: allocationId, revision: generation }
    },
  )
}
