import { ObjectId } from 'mongodb'

import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { unavailable } from '@/lib/entitlements/scope'
import { teams, users } from '@/lib/identity/shared'
import { finiteIncluded } from '@/lib/metering/journal'

import { controls } from './access'
import { fundingRestrictions, teamFor } from './funding'
import { allowanceHistory, mask, memberUsage } from './member-usage'
import { allowance, GLOBAL, policy } from './policy'
import { adminStore } from './store'

import type { Detail, Organization, Query } from './contract'
import type { Transaction } from '@/lib/billing/storage'
import type { NgertiinTeamDoc } from '@/lib/identity/shared'

function organization(doc: NgertiinTeamDoc): Organization {
  const id = doc._id.toHexString()

  return {
    id,
    label: `Team ${id.slice(-6).toUpperCase()}`,
    members: doc.members.filter((m) => !m.deletedAt).length,
    created: doc.createdAt.toISOString(),
  }
}

// An operations reference may cover multiple teams or a global stop. In
// that case keep the audit trail unscoped until a team is selected.
async function operationScope(tx: Transaction, ref: string, teamId?: string) {
  const { audit, stops } = adminStore()
  const scopes = new Set<string>()

  for (const log of [audit, stops]) {
    const entries = await log
      .aggregate<{ _id: string }>(
        [
          {
            $match: {
              caseRef: ref,
              ...(teamId ? { teamId } : {}),
              action: { $nin: ['lookup', 'dashboard'] },
            },
          },
          { $group: { _id: { $ifNull: ['$teamId', GLOBAL] } } },
          { $limit: 2 },
        ],
        { session: tx.session },
      )
      .toArray()

    for (const row of entries) scopes.add(row._id)
  }
  if (!scopes.size) throw unavailable()

  return scopes.size === 1 ? [...scopes][0] : GLOBAL
}

type Selection = { teamId?: string; matchedRef?: string; operationId?: string; match?: string }
async function supportLookup(tx: Transaction, lookup: string, teamId?: string): Promise<Selection> {
  const opts = { session: tx.session }
  const { incidents } = adminStore()
  let ticket = await incidents.findOne({ ref: lookup }, opts)

  // Confirmed usage also has a customer-facing reference, even when no
  // incident was opened. Resolve it with the same team and audit checks.
  if (!ticket) {
    const hold = await cloudStore().holds.findOne({ supportRef: lookup }, opts)

    if (!hold || (teamId && hold.teamId !== teamId)) throw unavailable()
    const { teamId: scope, userId, operationId } = hold

    ticket = await incidents.findOne(
      { teamId: scope, userId, operationId },
      { ...opts, sort: { at: -1 } },
    )
    if (!ticket) return { teamId: scope, match: userId, matchedRef: lookup, operationId }
  }
  if (teamId && ticket.teamId !== teamId) throw unavailable()

  return {
    teamId: ticket.teamId === GLOBAL ? undefined : ticket.teamId,
    matchedRef: ticket.ref,
    operationId: ticket.operationId,
    match: ticket.userId,
  }
}

async function resolveLookup(tx: Transaction, { lookup, teamId }: Query): Promise<Selection> {
  if (!lookup) return { teamId }
  const opts = { session: tx.session }

  if (lookup.startsWith('NG-')) return supportLookup(tx, lookup, teamId)
  if (lookup.startsWith('OPS-')) {
    const scope = await operationScope(tx, lookup, teamId)

    return { teamId: scope === GLOBAL ? undefined : scope, matchedRef: lookup }
  }
  const id = ObjectId.isValid(lookup) ? new ObjectId(lookup) : undefined
  const user = await users().findOne(
    { deletedAt: { $exists: false }, ...(id ? { _id: id } : { email: lookup.toLowerCase() }) },
    { ...opts, projection: { _id: 1 } },
  )

  if (user) return { teamId, match: user._id.toHexString() }
  if (id && (!teamId || teamId === lookup)) return { teamId: lookup }
  throw unavailable()
}

// A private reference resolves to one team. Exact account lookup enumerates
// only current memberships. No regex, substring, title or content search.
export async function select(tx: Transaction, q: Query) {
  const opts = { session: tx.session }
  const live = { deletedAt: { $exists: false as const } }
  const resolved = await resolveLookup(tx, q)
  const { matchedRef, operationId, match } = resolved
  let teamId = resolved.teamId

  if (teamId && (!match || matchedRef))
    return { teamId, matchedRef, match, operationId, list: [] as Organization[] }
  const filter =
    match && !matchedRef
      ? {
          members: { $elemMatch: { userId: new ObjectId(match), ...live } },
          ...(teamId ? { _id: new ObjectId(teamId) } : {}),
        }
      : {}
  const recent = await teams()
    .find({ ...live, ...filter }, { ...opts, projection: { members: 1, createdAt: 1 } })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  if (match && !matchedRef) {
    if (!recent.length) throw unavailable()
    if (recent.length === 1) teamId = recent[0]?._id.toHexString()
  }
  const list = recent.map(organization)

  return { teamId, matchedRef, match, operationId, list }
}

export const opRef = (operationId: string) => digest(operationId).slice(0, 12).toUpperCase()
export async function customer(
  tx: Transaction,
  owner: string,
  teamId: string,
  match?: string,
  operationId?: string,
): Promise<Detail> {
  const org = await teamFor(tx, teamId)
  const opts = { session: tx.session }
  const { accounts, buckets, periods, journal, holds, events } = cloudStore()
  const p = await policy(tx, teamId)
  const account = await accounts.findOne({ _id: teamId }, opts)
  const active = org.members.filter((m) => !m.deletedAt)
  const people = await users()
    .find(
      { _id: { $in: active.map((m) => m.userId) }, deletedAt: { $exists: false } },
      { ...opts, projection: { email: 1 } },
    )
    .toArray()
  const members = active.map((m) => {
    const id = m.userId.toHexString()
    const user = people.find((row) => row._id.equals(m.userId))

    return {
      id,
      email: mask(user?.email),
      role: m.role,
      joined: m.joinedAt.toISOString(),
      verified: Boolean(user?.email),
      until: p.members?.[id]?.toISOString(),
      match: id === match,
    }
  })
  const funding = await periods.find({ teamId }, opts).sort({ start: -1 }).limit(12).toArray()
  const balances = await buckets
    .find({ teamId, periodId: { $in: funding.map((x) => x._id) } }, opts)
    .sort({ end: -1 })
    .toArray()
  const rows = await journal.find({ teamId }, opts).sort({ at: -1, _id: -1 }).limit(100).toArray()
  const reservations = await holds
    .find({ teamId }, opts)
    .sort({ at: -1, _id: -1 })
    .limit(100)
    .toArray()

  // Retain the exact case evidence even after it ages out of the recent page.
  if (operationId) {
    const linked = { teamId, operationId }
    const entries = await journal
      .find({ ...linked, _id: { $nin: rows.map((r) => r._id) } }, opts)
      .sort({ at: -1, _id: -1 })
      .limit(100)
      .toArray()
    const related = await holds
      .find({ ...linked, _id: { $nin: reservations.map((r) => r._id) } }, opts)
      .sort({ at: -1, _id: -1 })
      .limit(100)
      .toArray()

    rows.push(...entries)
    reservations.push(...related)
  }
  const reversed = await journal.distinct(
    'sourceId',
    { teamId, kind: 'reverse', sourceId: { $in: rows.map((j) => j._id) } },
    opts,
  )
  const timeline = await events
    .find({ teamId }, { ...opts, projection: { at: 1, kind: 1, userId: 1 } })
    .sort({ at: -1 })
    .limit(30)
    .toArray()
  const changes = await adminStore()
    .audit.find(
      { teamId, actor: 'owner', outcome: 'allowed', action: { $nin: ['lookup', 'dashboard'] } },
      { ...opts, projection: { at: 1, action: 1 } },
    )
    .sort({ at: -1 })
    .limit(30)
    .toArray()

  return {
    team: organization(org),
    controls: controls(p),
    members,
    accountRevision: account?.revision ?? 0,
    contactId: account?.contactId,
    seat: account?.seat?.userId,
    ...fundingRestrictions(org, account, owner),
    suspended: Boolean(account?.suspended),
    usage: await memberUsage(tx, funding),
    allowanceHistory: await allowanceHistory(
      tx,
      teamId,
      members.find((m) => m.id === (match ?? account?.seat?.userId)),
    ),
    periods: funding.map((f) => ({
      periodId: f._id,
      userId: f.userId,
      start: f.start.toISOString(),
      end: f.end.toISOString(),
      frozen: Boolean(f.frozen),
    })),
    balances: balances.map((b) => ({
      id: b._id,
      periodId: b.periodId,
      unit: b.unit,
      revision: b.revision,
      included: finiteIncluded(b),
      unlimitedSpent: b.unlimitedSpent,
      unlimited: b.unlimited,
      used: b.debited - b.reversed,
      held: b.held,
      expired: b.expired,
      reversed: b.reversed,
      refunded: b.refunded,
      available: b.end > tx.now ? allowance(b, p) : 0,
      end: b.end.toISOString(),
    })),
    postings: rows.map((j) => ({
      id: j._id,
      at: j.at.toISOString(),
      userId: j.userId,
      kind: j.kind,
      unit: j.unit,
      amount: j.amount,
      bucketId: j.bucketId,
      operation: opRef(j.operationId),
      corrected: reversed.includes(j._id),
      sponsored: j.sponsored,
      ...(j.kind === 'reverse' ? { source: j.sourceId } : {}),
    })),
    holds: reservations.map((h) => ({
      id: h._id,
      operation: opRef(h.operationId),
      state: h.state,
      unit: h.unit,
      amount: h.amount,
      at: h.at.toISOString(),
      deadline: (h.pendingUntil ?? h.deadline).toISOString(),
      charged: h.charged,
      supplierNanoUsd: h.receipt?.supplierNanoUsd,
      tokens: h.receipt?.tokens,
      userId: h.userId,
      generation: h.generation,
    })),
    timeline: [
      ...timeline.map((e) => ({ at: e.at.toISOString(), kind: e.kind, userId: e.userId })),
      ...changes.map((e) => ({ at: e.at.toISOString(), kind: e.action })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 30),
  }
}
