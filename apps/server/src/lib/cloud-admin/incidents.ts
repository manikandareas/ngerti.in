import { randomBytes } from 'node:crypto'

import { cloudStore } from '@/lib/billing/records'
import { hashToken } from '@/lib/oauth/tokens'

import { adminStore } from './store'

import type { Incident } from './store'
import type { Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const supportReference = () => `NG-${randomBytes(8).toString('hex').toUpperCase()}`

type Details = Pick<
  Incident,
  | 'kind'
  | 'trigger'
  | 'reason'
  | 'allocationId'
  | 'generation'
  | 'operationId'
  | 'lastSuccess'
  | 'next'
>
export async function openIncident(
  tx: Transaction,
  member: Member,
  source: string,
  details: Details,
) {
  const _id = hashToken(JSON.stringify([member.teamId, member.userId, source, details.kind]))
  const { incidents } = adminStore()
  const item: Incident = {
    _id,
    teamId: member.teamId,
    userId: member.userId,
    ...details,
    ref: supportReference(),
    ownerAlert: 'queued',
    at: tx.now,
    state: 'open',
    revision: 1,
  }
  const event = await incidents.findOneAndUpdate(
    { _id },
    { $setOnInsert: item },
    { session: tx.session, upsert: true, returnDocument: 'after' },
  )

  if (!event) throw new Error('Could not record incident')

  return event
}

export async function recordException(tx: Transaction, member: Member, target: string) {
  const { holds, events, accounts, allocations } = cloudStore()
  const opts = { session: tx.session }
  const scope = { teamId: member.teamId, userId: member.userId }
  const hold = await holds.findOne({ ...scope, _id: target }, opts)

  if (hold) {
    const interval = await cloudStore().intervals.findOne({ ...scope, holdId: target }, opts)

    return openIncident(tx, member, target, {
      kind: hold.state === 'pending' ? 'pending_usage' : 'usage_loss',
      operationId: hold.operationId,
      generation: hold.generation,
      ...(interval ? { allocationId: interval.allocationId } : {}),
    })
  }
  const event = await events.findOne({ ...scope, _id: target }, opts)

  if (event) {
    const run =
      event.kind === 'stop'
        ? await cloudStore().runs.findOne({ ...scope, _id: event.target }, opts)
        : null
    const machine = await allocations.findOne(
      { ...scope, _id: run?.allocationId ?? event.target, generation: event.generation },
      opts,
    )

    return openIncident(tx, member, target, {
      kind: event.kind === 'stop' || event.kind === 'pause' ? 'stop_pending' : 'supplier_unknown',
      operationId: event._id,
      ...(machine ? { allocationId: machine._id, generation: machine.generation } : {}),
    })
  }
  const machine = await allocations.findOne({ ...scope, _id: target }, opts)

  if (machine)
    return openIncident(tx, member, `${target}-${String(machine.generation)}`, {
      kind: 'unmatched_machine',
      allocationId: machine._id,
      generation: machine.generation,
    })
  const period = await cloudStore().periods.findOne({ ...scope, _id: target }, opts)

  if (period?.frozen)
    return openIncident(tx, member, target, {
      kind: 'billing_review',
      reason: 'billing_action_required',
    })
  const account = await accounts.findOne({ _id: member.teamId }, opts)

  return openIncident(tx, member, target, {
    kind: account?.suspended ? 'ledger_mismatch' : 'setup_failed',
  })
}

// Delivery providers set the durable job state. A late failure reopens the
// original reference exactly once without queueing a replacement email.
export async function alertFailedNotices(tx: Transaction) {
  const { notifications, incidents } = adminStore()
  const opts = { session: tx.session }

  for await (const n of notifications
    .find({ state: 'failed', alertedAt: { $exists: false } }, opts)
    .limit(50)) {
    const result = await incidents.updateOne(
      { teamId: n.teamId, userId: n.userId, ref: n.ref },
      {
        $set: { state: 'open', updated: tx.now, next: 'contact_customer', ownerAlert: 'queued' },
        $inc: { revision: 1 },
      },
      opts,
    )

    if (!result.matchedCount && n.topic) {
      await incidents.updateOne(
        { ref: n.ref },
        {
          $setOnInsert: {
            _id: hashToken(n._id),
            ref: n.ref,
            teamId: n.teamId,
            userId: n.userId,
            kind: 'notification_failed',
            ownerAlert: 'queued',
            allocationId: n.allocationId,
            generation: n.generation,
            at: tx.now,
            state: 'open',
            revision: 1,
            next: 'contact_customer',
          },
        },
        { ...opts, upsert: true },
      )
    }
    if (result.matchedCount || n.topic)
      await notifications.updateOne({ _id: n._id }, { $set: { alertedAt: tx.now } }, opts)
  }
}
