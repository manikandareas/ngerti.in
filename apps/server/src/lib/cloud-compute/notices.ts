import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { supportReference } from '@/lib/cloud-admin/incidents'
import { adminStore } from '@/lib/cloud-admin/store'

import { generationOf } from './progress'
import { operations, waiting } from './store'

import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'
import type { Notification } from '@/lib/cloud-admin/store'

export async function notifyReady(tx: Transaction, machine: Allocation) {
  const { teamId, userId, joinedAt } = machine
  const opts = { session: tx.session }
  const scope = {
    ...generationOf(machine),
    notify: true,
    state: { $in: waiting },
    notifiedAt: { $exists: false },
  }
  const first = await operations().findOne(scope, { ...opts, sort: { createdAt: 1 } })

  if (!first) return
  const ref = first.ref
  const notice: Notification = {
    teamId,
    userId,
    joinedAt,
    ref,
    ...generationOf(machine),
    topic: 'ready',
    kind: 'email',
    at: tx.now,
    state: 'queued',
    _id: digest(machine._id, machine.generation, 'ready'),
  }

  await adminStore().notifications.insertOne(notice, opts)
  await operations().updateMany(scope, { $set: { notifiedAt: tx.now } }, opts)
}

export async function warnRetention(tx: Transaction, machine: Allocation, until: Date) {
  const remaining = until.getTime() - tx.now.getTime()

  if (remaining <= 0 || remaining > 3 * 86400_000) return
  const days = remaining <= 86400_000 ? 1 : 3
  const { teamId, userId, joinedAt } = machine
  const notice: Notification = {
    teamId,
    userId,
    joinedAt,
    ref: supportReference(),
    ...generationOf(machine),
    topic: 'retention',
    retentionUntil: until,
    kind: 'email',
    at: tx.now,
    state: 'queued',
    _id: digest(machine._id, until, days),
  }

  await adminStore().notifications.updateOne(
    { _id: notice._id },
    { $setOnInsert: notice },
    { session: tx.session, upsert: true },
  )
}

export async function applicable(tx: Transaction, notice: Notification) {
  if (!notice.topic) return true
  const machine = await cloudStore().allocations.findOne(
    {
      _id: notice.allocationId,
      generation: notice.generation,
      teamId: notice.teamId,
      userId: notice.userId,
      joinedAt: notice.joinedAt,
      live: true,
      cleanupAfter: { $exists: false },
    },
    { session: tx.session },
  )

  if (!machine) return false
  if (notice.topic === 'ready')
    return (
      machine.desired === 'running' &&
      ['ready', 'running'].includes(machine.state) &&
      machine.hardStop > tx.now
    )

  return Boolean(
    machine.retentionUntil &&
    machine.retentionUntil > tx.now &&
    machine.retentionUntil.getTime() === notice.retentionUntil?.getTime(),
  )
}
