import { randomUUID } from 'node:crypto'

import { cloudStore } from '@/lib/billing/records'

import { acceptStart } from './admission'
import { deletePrivateComputer } from './exit/deletion'
import { account, simulatedFleet } from './fixture.test-support'
import { maintainRetention } from './retention'
import { stepFleet } from './worker'

import type { Member } from '@/lib/billing/records'

export async function fixture() {
  const { member, managedOffer, contactId } = await account()
  const simulator = simulatedFleet()
  const { fleet } = simulator
  const current = () => cloudStore().allocations.findOne({ ...member, live: true })
  const step = async (count = 1) => {
    for (let n = 0; n < count; n++) await stepFleet(fleet)
  }
  const start = async () => {
    const old = await current()
    const input = {
      source: 'manual' as const,
      revision: managedOffer.revision,
      ...(old ? { allocationId: old._id, generation: old.generation } : {}),
    }

    return acceptStart(member, randomUUID(), input, input)
  }
  const cleanup = async () => {
    const row = await current()

    if (!row) return
    await deletePrivateComputer(member, randomUUID(), {
      computerId: row._id,
      generation: row.generation,
    })
    await step(2)
    await maintainRetention()
    await step(2)
    if (await current()) throw new Error('Cleanup did not finish')
  }

  return { ...simulator, start, step, current, cleanup, member, contactId, managedOffer }
}

export async function retry(member: Member) {
  await cloudStore().events.updateMany(
    { ...member, state: 'pending' },
    { $set: { nextAt: new Date() } },
  )
}
