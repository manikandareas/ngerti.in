// Invoked only by the disposable loopback drill. startFixture rejects existing
// collections and every database other than an isolated local Cloud test.
import { computer, customer, fund, startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { guardCloudRoutine } from '@/lib/cloud-admin/routine'
import { adminStore } from '@/lib/cloud-admin/store'
import { closeDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { requestPause } from '@/lib/metering/allocations'
import { dispatchCall, reserveCall } from '@/lib/metering/calls'
import { settleCall } from '@/lib/metering/holds'
import { finishRun } from '@/lib/metering/runs'
import { waitlist } from '@/lib/waitlist-store'

try {
  const owner = await startFixture()

  await waitlist().insertMany([
    {
      _id: 'ari@example.invalid',
      createdAt: new Date(),
      useCase: 'Review customer feedback and draft weekly product updates.',
    },
    {
      _id: 'nia@example.invalid',
      createdAt: new Date(),
      useCase: 'Prepare a weekly sales report from CSV exports.',
    },
  ])
  const first = await fund(await customer(), 1)
  const { teamId, userId } = first
  const { machine, start, finishPause, conversation, routine } = await computer(first)
  const lease = await start()
  const hold = await reserveCall(lease, 'private-call', 'test', {
    inputLimit: 9000,
    outputLimit: 10000,
    minimumOutput: 1,
  })
  const claim = { ...lease, holdId: hold._id }

  if (!(await dispatchCall(claim))) throw new Error('Synthetic dispatch failed')
  await settleCall(claim, {
    reference: crypto.randomUUID(),
    actual: hold.amount,
    tokens: 10600,
    supplierNanoUsd: 7890000,
    at: new Date(),
  })
  await finishRun(lease)
  await requestPause({ teamId, userId }, machine._id, machine.generation)
  await finishPause()
  try {
    await guardCloudRoutine(await routine(), conversation)
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'managed_ai_exhausted') throw error
  }
  const incident = await adminStore().incidents.findOne({ teamId, kind: 'routine_blocked' })

  if (!incident) throw new Error('Missing synthetic Routine refusal')
  const second = await fund(await customer())

  await computer(second)
  const unfunded = await customer()

  await customer(owner)
  process.stdout.write(`Blocked Routine reference ${incident.ref}\n`)
  process.stdout.write(`Unfunded test account ${unfunded.userId}@example.invalid\n`)
} finally {
  await closeDb()
}
