import { config } from '@/config'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { currentMember, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { verifySnapshot } from '@/lib/metering/recovery'
import { stopWork } from '@/lib/metering/stop'

import { invalid } from './audit'
import { GLOBAL, policy } from './policy'
import { adminStore } from './store'

import type { Command, Service } from './contract'
import type { Policy } from './store'
import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const pending = () =>
  new AppError(
    409,
    'reconciliation_required',
    'Verify outstanding usage, stops and supplier state first',
  )

export function gates(): Record<Service, boolean> {
  const { stopped, enrollment, provisioning, managedAI } = config.cloud

  return { all: !stopped, ai: managedAI, enrollment, provisioning }
}

export async function reconciled(
  tx: Transaction,
  teamId?: string,
  userId?: string,
  service: Service = 'all',
) {
  const scope = { ...(teamId ? { teamId } : {}), ...(userId ? { userId } : {}) }
  const opts = { session: tx.session }
  const { allocations, holds, events, buckets } = cloudStore()

  if (service === 'enrollment') return
  const unit: { unit?: 'ai_nano_usd' | 'computer_seconds' } = {}

  if (service === 'ai') unit.unit = 'ai_nano_usd'
  if (service === 'provisioning') unit.unit = 'computer_seconds'
  for await (const bucket of buckets.find(
    { ...scope, ...unit },
    { ...opts, projection: { _id: 1 } },
  )) {
    if (!(await verifySnapshot(tx, bucket._id)).matches) throw pending()
  }

  if (
    await holds.findOne(
      {
        ...scope,
        ...unit,
        $or: [{ state: 'pending' }, { state: 'dispatching', deadline: { $lte: tx.now } }],
      },
      opts,
    )
  )
    throw pending()
  if (
    service !== 'provisioning' &&
    (await holds.findOne(
      {
        ...scope,
        unit: 'ai_nano_usd',
        state: { $in: ['dispatching', 'reserved'] },
        runId: { $exists: true },
      },
      opts,
    ))
  )
    throw pending()
  if (
    service !== 'ai' &&
    (await events.findOne({ ...scope, kind: 'provision', state: { $ne: 'done' } }, opts))
  )
    throw pending()
  if (service === 'ai') {
    if (
      await allocations.findOne(
        { ...scope, live: true, modelPayer: 'cloud', state: { $in: ['provisioning', 'unknown'] } },
        opts,
      )
    )
      throw pending()

    return
  }
  await reconcileStops(tx, scope, service)
}

async function reconcileStops(
  tx: Transaction,
  scope: { teamId?: string; userId?: string },
  service: Service,
) {
  const { allocations, events, intervals, runs } = cloudStore()
  const opts = { session: tx.session }

  if (
    service === 'all' &&
    (await events.findOne({ ...scope, kind: 'resume', state: { $ne: 'done' } }, opts))
  )
    throw pending()
  if (
    (await allocations.findOne(
      { ...scope, state: { $in: ['unknown', 'pausing', 'cleanup_pending'] } },
      opts,
    )) ||
    (await events.findOne(
      {
        ...scope,
        kind: { $in: ['stop', 'pause', 'delete', 'provision', 'resume'] },
        state: 'pending',
      },
      opts,
    )) ||
    (await intervals.findOne({ ...scope, open: true, cutoff: { $lte: tx.now } }, opts)) ||
    (await runs.findOne({ ...scope, state: 'stop_requested' }, opts))
  )
    throw pending()
}

type Switch = Extract<Command, { action: 'stop' | 'reopen' | 'suspend' | 'restore' }>
export async function setControl(tx: Transaction, p: Policy, c: Switch, id: string) {
  if (c.action === 'stop' || c.action === 'reopen') return switchAdmission(tx, p, c, id)

  return changeSuspension(tx, p, c)
}

async function switchAdmission(
  tx: Transaction,
  p: Policy,
  c: Extract<Switch, { action: 'stop' | 'reopen' }>,
  id: string,
) {
  if (c.teamId && c.service === 'enrollment') throw invalid()
  const prior = p.stops[c.service]

  if (c.action === 'stop') {
    if (prior) throw stale()
    p.stops[c.service] = id

    return { subject: c.service, before: 'enabled', after: 'stopped', code: id }
  }
  if (prior !== c.stopId) throw stale()
  if (!gates()[c.service] || !gates().all)
    throw new AppError(403, 'service_disabled', 'Deployment settings block this service')
  await reconciled(tx, c.teamId, undefined, c.service)
  const { [c.service]: removed, ...remaining } = p.stops

  p.stops = remaining

  return { subject: c.service, before: 'stopped', after: 'reconciled', code: removed }
}

async function changeSuspension(
  tx: Transaction,
  p: Policy,
  c: Extract<Switch, { action: 'suspend' | 'restore' }>,
) {
  const { teamId, userId } = c

  if (userId) await currentMember(tx, { teamId, userId }, true)
  const until = userId ? p.members?.[userId] : p.until

  if (c.action === 'suspend') {
    const end = new Date(tx.now.getTime() + c.hours * 3600_000)

    if (until && until > tx.now) throw stale()
    if (userId) p.members = { ...p.members, [userId]: end }
    else p.until = end
    if (userId) await stopWork(tx, { teamId, userId })
    else {
      const ids = await cloudStore().allocations.distinct(
        'userId',
        { teamId, live: true },
        { session: tx.session },
      )

      for (const member of ids) await stopWork(tx, { teamId, userId: member })
    }

    return { subject: userId ?? teamId, before: 'active', after: end.toISOString() }
  }
  if (!until || until <= tx.now) throw stale()
  await reconciled(tx, teamId, userId)
  if (userId) delete p.members?.[userId]
  else delete p.until

  return { subject: userId ?? teamId, before: until.toISOString(), after: 'restored' }
}

type Machine = Extract<Command, { allocationId: string }>
async function drain(tx: Transaction, c: Extract<Machine, { action: 'drain' }>, userId: string) {
  const { teamId, allocationId, generation } = c
  const scope = { teamId, userId, allocationId, generation }
  const opts = { session: tx.session }
  const { runs } = cloudStore()

  await policy(tx, GLOBAL, true)
  const run = await runs.findOne({ ...scope, state: 'active', expiresAt: { $gt: tx.now } }, opts)

  if (!run || digest(run.worker) !== c.worker) throw stale()
  const old = await adminStore().drains.findOneAndUpdate(
    { _id: c.worker },
    { $set: { at: tx.now, active: true } },
    { ...opts, upsert: true },
  )

  if (old?.active) throw stale()

  return { subject: c.worker.slice(0, 12), before: 'accepting', after: 'draining' }
}

async function releaseQuarantine(tx: Transaction, machine: Allocation) {
  const { allocations, intervals } = cloudStore()
  const { teamId, userId, _id, generation, quarantinedAt } = machine
  const scope = { teamId, userId, generation, allocationId: _id }
  const opts = { session: tx.session }

  if (
    !quarantinedAt ||
    machine.state !== 'paused' ||
    !machine.diskId ||
    !machine.lastObservedAt ||
    (await intervals.findOne({ ...scope, open: true }, opts))
  )
    throw pending()
  await reconciled(tx, teamId, userId)
  const cleared: { quarantinedAt: ''; issue?: '' } = { quarantinedAt: '' }

  if (machine.issue === 'restored_state') cleared.issue = ''
  const result = await allocations.updateOne(
    { _id, teamId, userId, generation, live: true, quarantinedAt, state: 'paused' },
    { $unset: cleared },
    opts,
  )

  if (!result.modifiedCount) throw stale()
}

export async function machineAction(tx: Transaction, c: Machine) {
  const { allocations } = cloudStore()
  const { teamId, generation, allocationId } = c
  const filter = { teamId, _id: allocationId, generation, live: true }
  const opts = { session: tx.session }
  const machine = await allocations.findOne(filter, opts)

  if (!machine) throw stale()
  const subject = `${allocationId} / ${String(generation)}`

  if (c.action === 'drain') return drain(tx, c, machine.userId)
  if (c.action === 'release') {
    await releaseQuarantine(tx, machine)

    return { subject, before: 'quarantined', after: 'paused' }
  }
  if (c.action === 'pause' && machine.desired !== 'running') throw stale()
  if (c.action === 'quarantine') {
    if (machine.quarantinedAt) throw stale()
    await allocations.updateOne(filter, { $set: { quarantinedAt: tx.now } }, opts)
  }
  await stopWork(tx, machine)
  const fresh = await allocations.findOne({ _id: allocationId, teamId, generation }, opts)

  return {
    subject,
    before: machine.state,
    after: (c.action === 'quarantine' ? 'quarantined / ' : '') + (fresh?.state ?? 'pending'),
  }
}
