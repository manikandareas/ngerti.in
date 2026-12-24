import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { allowance, blocked, disabled, GLOBAL, policy } from '@/lib/cloud-admin/policy'
import { adminStore } from '@/lib/cloud-admin/store'
import { posted } from '@/lib/metering/journal'

import { activePeriod, assignable, currentMember, sameSeat } from './scope'

import type { Bucket, Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

function meter(bucket: Bucket, usable: boolean, limits: Awaited<ReturnType<typeof policy>>) {
  return {
    unit: bucket.unit,
    included: bucket.included,
    posted: posted(bucket),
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

export function cloudSummary(member: Member) {
  return cloudTransaction(async (tx) => {
    const { seat, legacy, consent } = await currentMember(tx, member)
    const { session, now } = tx
    const { accounts, allocations, requests, buckets } = cloudStore()
    const account = await accounts.findOne({ _id: member.teamId }, { session })
    const cloud = !legacy && account?.authority === 'cloud'
    const own = cloud && sameSeat(account.seat, seat)
    const period = await visiblePeriod(tx, seat, own)
    const active = Boolean(period && period.end > now)
    const global = await policy(tx, GLOBAL)
    const limits = await policy(tx, member.teamId)
    const restricted = blocked(limits, member.userId, now)
    const suspended = Boolean(
      config.cloud.stopped ||
      account?.suspended ||
      period?.frozen ||
      disabled(global, 'all', now) ||
      restricted,
    )
    const eligible = cloud && !restricted && (await assignable(tx, account))
    const requested =
      eligible &&
      (await requests.findOne(
        { ...seat, revision: account.revision, state: 'pending' },
        { session },
      ))
    const allocation = own ? await allocations.findOne({ ...seat, live: true }, { session }) : null
    const notices = own
      ? await adminStore()
          .notifications.find({ ...seat, kind: 'inbox', state: 'recorded' }, { session })
          .sort({ at: -1 })
          .limit(10)
          .toArray()
      : []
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
    const funded = (unit: Bucket['unit']) => meters.some((b) => b.unit === unit && b.available > 0)
    const computerFunded = funded('computer_seconds')
    const aiFunded = funded('ai_nano_usd')

    return {
      version: 1 as const,
      ...(notices.length
        ? {
            notices: notices.map((n) => ({
              ref: n.ref,
              reason: n.reason,
              at: n.at.toISOString(),
              action: 'review_routine' as const,
            })),
          }
        : {}),
      asOf: now.toISOString(),
      revision: cloud ? account.revision : 0,
      seat: seatState(own, suspended, active, Boolean(period)),
      accessRequested: Boolean(requested),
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
      computer: allocation ? { state: allocation.state, generation: allocation.generation } : null,
      meters,
      capabilities: { computerFunded, aiFunded, consentRequired: aiFunded && !consent },
      // Synthetic grants exercise accounting only. Do not advertise a live start.
      actions: {
        requestAccess: eligible && !requested,
        provision: false,
        managedAI: false,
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
