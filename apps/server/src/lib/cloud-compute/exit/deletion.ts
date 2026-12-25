import { mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { ended, operations } from '@/lib/cloud-compute/store'
import { currentMember, sameSeat, unavailable } from '@/lib/entitlements/scope'
import { allocationFor } from '@/lib/metering/allocations'
import { stopWork } from '@/lib/metering/stop'

import { revokeExports } from './store'

import type { Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Target = { computerId: string; generation: number }

/**
 * Records the owner's decision and stops work. The lifecycle worker deletes the
 * disk once the pause is confirmed; `cleanupAfter` keeps it from resuming first.
 */
export async function scheduleDeletion(
  tx: Transaction,
  member: Member,
  { computerId, generation }: Target,
) {
  const { session, now } = tx
  const { seat } = await currentMember(tx, member, true)
  const machine = await allocationFor(tx, seat, computerId, generation)

  if (!sameSeat(machine, seat)) throw unavailable()
  await revokeExports(tx, seat)
  if (machine.desired !== 'deleted') {
    await stopWork(tx, seat)
    await operations().updateMany(
      { allocationId: computerId, state: { $nin: ended } },
      { $set: { state: 'cancel_requested', changedAt: now } },
      { session },
    )
    // A Computer that was never ordered is already gone at this point.
    await cloudStore().allocations.updateOne(
      { _id: computerId, generation, live: true },
      { $set: { cleanupAfter: now, retentionUntil: now } },
      { session },
    )
  }

  return { id: computerId, revision: generation }
}

export function deletePrivateComputer(member: Member, key: string, target: Target) {
  return mutate(
    { teamId: member.teamId, actorId: member.userId, key, reason: 'user_request' },
    'delete_computer',
    [target.computerId, target.generation],
    (tx) => scheduleDeletion(tx, member, target),
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}
