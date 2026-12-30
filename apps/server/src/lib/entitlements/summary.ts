import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { allowance, blocked, disabled, GLOBAL, policy } from '@/lib/cloud-admin/policy'
import { computerStatus } from '@/lib/cloud-compute/operations'
import { managedStatus } from '@/lib/managed-ai/activity'
import { managedCatalog, managedRuntime } from '@/lib/managed-ai/catalog'
import { cloudRoutines } from '@/lib/managed-ai/routines'
import { currentThreshold, flashTariff, posted } from '@/lib/metering/journal'
import { trialStatus } from '@/lib/waitlist-store'

import { activePeriod, assignable, currentMember, sameSeat } from './scope'

import type { Account, Allocation, Bucket, Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

function meter(bucket: Bucket, usable: boolean, limits: Awaited<ReturnType<typeof policy>>) {
  return {
    unit: bucket.unit,
    included: bucket.included,
    unlimitedSpent: bucket.unlimitedSpent,
    ...(usable && bucket.unlimited && { unlimited: true }),
    posted: posted(bucket),
    spent: bucket.debited - bucket.reversed,
    threshold: currentThreshold(bucket),
    held: bucket.held,
    available: usable ? allowance(bucket, limits) : 0,
  }
}

function seatState(own: boolean, suspended: boolean, active: boolean, expired: boolean) {
  if (!own) return 'unassigned'
  if (suspended) return 'suspended'
  if (active) return 'active'

  return expired ? 'expired' : 'unfunded'
}

async function visiblePeriod(tx: Transaction, seat: Seat, own: boolean) {
  if (!own) return null

  return (
    (await activePeriod(tx, seat)) ??
    cloudStore().periods.findOne(
      { ...seat, end: { $lte: tx.now } },
      { session: tx.session, sort: { end: -1 } },
    )
  )
}

async function accessRequest(
  tx: Transaction,
  seat: Seat,
  account: Account | null,
  restricted: boolean,
) {
  if (!account || restricted || !(await assignable(tx, account))) {
    return { accessRequested: false, requestAccess: false }
  }
  const requested = await cloudStore().requests.findOne(
    { ...seat, revision: account.revision, state: 'pending' },
    { session: tx.session },
  )

  return { accessRequested: Boolean(requested), requestAccess: !requested }
}

async function readEntitlement(tx: Transaction, seat: Seat, legacy: boolean) {
  const { session, now } = tx
  const { accounts } = cloudStore()
  const account = await accounts.findOne({ _id: seat.teamId }, { session })
  const cloud = !legacy && account?.authority === 'cloud'
  const own = cloud && sameSeat(account.seat, seat)
  const period = await visiblePeriod(tx, seat, own)
  const active = Boolean(period && period.end > now)
  const global = await policy(tx, GLOBAL)
  const limits = await policy(tx, seat.teamId)
  const restricted = blocked(limits, seat.userId, now)
  const suspended =
    config.cloud.stopped ||
    Boolean(account?.suspended) ||
    Boolean(period?.frozen) ||
    disabled(global, 'all', now) ||
    restricted

  const access = await accessRequest(tx, seat, cloud ? account : null, restricted)
  const revision = cloud ? account.revision : 0
  const trial = await trialStatus(tx, seat, period, !legacy && !account)

  return { ...access, own, revision, period, active, suspended, limits, global, trial }
}

type Entitlement = Awaited<ReturnType<typeof readEntitlement>>

async function readBalances(tx: Transaction, member: Member, entitlement: Entitlement) {
  const { period, suspended, active, global, limits } = entitlement
  const { session, now } = tx
  const { buckets } = cloudStore()
  const balances = period
    ? await buckets.find({ ...member, periodId: period._id }, { session }).toArray()
    : []
  const meters = balances.map((b) =>
    meter(
      b,
      !suspended &&
        active &&
        (b.unit !== 'ai_nano_usd' ||
          (!disabled(global, 'ai', now) && !disabled(limits, 'ai', now))),
      limits,
    ),
  )
  const low = meters.some((m) => !m.unlimited && (m.threshold !== null || !m.available))
  const funded = (unit: Bucket['unit'], minimum: number) =>
    meters.some((b) => b.unit === unit && (b.unlimited === true || b.available >= minimum))

  return {
    meters,
    low,
    computerFunded: funded('computer_seconds', 1),
    aiFunded: funded('ai_nano_usd', flashTariff(0, 1, 1)),
  }
}

function readyRuntime(allocation: Allocation | null, { revision, period }: Entitlement, now: Date) {
  const ready =
    allocation &&
    (allocation.modelPayer === 'cloud' || allocation.modelPayer === 'none') &&
    !allocation.quarantinedAt &&
    allocation.desired === 'running' &&
    allocation.revision === revision &&
    allocation.periodId === period?._id &&
    allocation.hardStop > now &&
    (allocation.state === 'ready' || allocation.state === 'running')

  return ready ? managedRuntime(allocation) : null
}

function managedOffer(
  member: Awaited<ReturnType<typeof currentMember>>,
  entitlement: Entitlement,
  allocation: Allocation | null,
  balances: Awaited<ReturnType<typeof readBalances>>,
  now: Date,
) {
  const { own } = entitlement
  const { seat, consent, noticeRevision } = member
  const { aiFunded, computerFunded } = balances
  const catalog = own ? managedCatalog(seat) : undefined
  const managedAI = Boolean(
    catalog &&
    config.cloud.managedAI &&
    aiFunded &&
    (computerFunded || allocation?.desired === 'running'),
  )

  return {
    managedAI,
    offer: catalog
      ? {
          ...catalog,
          accepted: consent,
          decisionRevision: noticeRevision,
          runtimeId: readyRuntime(allocation, entitlement, now),
        }
      : null,
  }
}

async function routineSummary(
  tx: Transaction,
  seat: Seat,
  allocation: Allocation | null,
  low: boolean,
) {
  const { notices, routines } = await cloudRoutines(tx, seat, allocation, low)

  if (!notices.length) return { routines }

  return {
    routines,
    notices: notices.map(({ ref, reason, at }) => ({
      ref,
      reason,
      at: at.toISOString(),
      action: 'review_routine' as const,
    })),
  }
}

async function recentActivity(
  tx: Transaction,
  member: Member,
  seat: Seat,
  { own, period }: Entitlement,
) {
  const { session } = tx
  const status = own && period ? await managedStatus(tx, seat, period._id) : null
  const oldest = own
    ? await cloudStore().holds.findOne(
        { ...member, state: 'pending', at: { $gte: seat.joinedAt } },
        { session, sort: { at: 1 } },
      )
    : null

  return {
    pendingSince: oldest?.at.toISOString() ?? null,
    activeRun: status?.active ?? null,
    stoppedRun: status?.stopped ?? null,
  }
}

export function cloudSummary(member: Member) {
  return cloudTransaction(async (tx) => {
    const current = await currentMember(tx, member)
    const { seat, legacy, consent, teamName } = current
    const { session, now } = tx
    const { allocations } = cloudStore()
    const entitlement = await readEntitlement(tx, seat, legacy)
    const { own, active, suspended, period, revision, accessRequested, requestAccess } = entitlement
    const allocation = own ? await allocations.findOne({ ...seat, live: true }, { session }) : null
    const balances = await readBalances(tx, member, entitlement)
    const { meters, low, aiFunded, computerFunded } = balances
    const routine = own ? await routineSummary(tx, seat, allocation, low) : { routines: [] }
    const { managedAI, offer } = managedOffer(current, entitlement, allocation, balances, now)
    const activity = await recentActivity(tx, member, seat, entitlement)
    const { computer, operations, provision } = await computerStatus(tx, seat, allocation, {
      active:
        own && active && !suspended && (computerFunded || allocation?.state === 'provisioning'),
      global: entitlement.global,
      team: entitlement.limits,
    })

    return {
      version: 1 as const,
      teamName,
      ...routine,
      asOf: now.toISOString(),
      revision,
      seat: seatState(own, suspended, active, Boolean(period)),
      accessRequested,
      trial: entitlement.trial,
      payer: own ? member.teamId : null,
      period: period
        ? {
            id: period._id,
            start: period.start.toISOString(),
            end: period.end.toISOString(),
            plan: period.plan,
            tariff: period.tariff,
          }
        : null,
      computer,
      ...(operations.length ? { operations } : {}),
      meters,
      capabilities: { computerFunded, aiFunded, consentRequired: aiFunded && !consent },
      offer,
      ...activity,
      actions: {
        requestAccess,
        provision,
        managedAI,
        checkout: false,
      },
    }
  })
}

export function cloudUsage(member: Member, periodId: string, cursor?: string) {
  return cloudTransaction(async (tx) => {
    const { session } = tx
    const { seat } = await currentMember(tx, member)
    const { periods, journal } = cloudStore()
    const period = await periods.findOne({ ...seat, _id: periodId }, { session })
    const scope = { ...member, periodId }
    const last = cursor ? await journal.findOne({ ...scope, _id: cursor }, { session }) : null

    if (!period || (cursor && !last)) return { entries: [], next: null }
    const before = last
      ? { $or: [{ at: { $lt: last.at } }, { at: last.at, _id: { $lt: last._id } }] }
      : {}
    const rows = await journal
      .find({ ...scope, ...before, kind: { $ne: 'loss' } }, { session })
      .sort({ at: -1, _id: -1 })
      .limit(51)
      .toArray()

    return {
      entries: rows.slice(0, 50).map((row) => ({
        id: row._id,
        operation: row.operationId,
        at: row.at.toISOString(),
        unit: row.unit,
        kind: row.kind,
        amount: row.amount,
        correctionOf: row.kind === 'reverse' ? row.sourceId : undefined,
      })),
      next: rows.length > 50 ? (rows[49]?._id ?? null) : null,
    }
  })
}
