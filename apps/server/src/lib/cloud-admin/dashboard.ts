import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'

import { access } from './access'
import { audit } from './audit'
import { projectBudget } from './budget'
import { customer, opRef, select } from './customers'
import { caps } from './funding'
import { overview } from './overview'
import { GLOBAL } from './policy'
import { credential } from './rotation'
import { adminStore } from './store'

import type { CaseRow, Computer, Dashboard, History, Query } from './contract'
import type { Principal } from './identity'
import type { Transaction } from '@/lib/billing/storage'

async function fleet(tx: Transaction, teamId?: string) {
  const { allocations, runs, intervals } = cloudStore()
  const opts = { session: tx.session }
  const machines = await allocations
    .find({ live: true, ...(teamId ? { teamId } : {}) }, opts)
    .sort({ lastObservedAt: -1 })
    .limit(50)
    .toArray()
  const result: Computer[] = []

  for (const m of machines) {
    const scope = {
      teamId: m.teamId,
      userId: m.userId,
      allocationId: m._id,
      generation: m.generation,
    }
    const run = await runs.findOne({ ...scope, state: { $in: ['active', 'stop_requested'] } }, opts)
    const latest =
      run ??
      (await runs.findOne(scope, {
        ...opts,
        sort: { startedAt: -1 },
        projection: { startedAt: 1, completedAt: 1 },
      }))
    const interval = await intervals.findOne(scope, opts)
    const worker = run ? digest(run.worker) : undefined

    result.push({
      id: m._id,
      teamId: m.teamId,
      userId: m.userId,
      generation: m.generation,
      state: m.state,
      desired: m.desired,
      lastSeen: m.lastObservedAt?.toISOString(),
      lastActivity: (latest?.completedAt ?? latest?.startedAt)?.toISOString(),
      lease: run?.expiresAt.toISOString(),
      worker,
      drained: Boolean(
        worker && (await adminStore().drains.findOne({ _id: worker, active: true }, opts)),
      ),
      quarantined: Boolean(m.quarantinedAt),
      disk: Boolean(m.diskId),
      deadline: m.deadline.toISOString(),
      hardStop: m.hardStop.toISOString(),
      cutoff: interval?.cutoff.toISOString(),
      retention: m.retentionUntil?.toISOString(),
      payer: m.modelPayer,
      requested: interval?.requestedAt.toISOString(),
      stopped: interval?.stoppedAt?.toISOString(),
      customerSeconds: interval?.customerSeconds,
      supplierSeconds: interval?.supplierSeconds,
    })
  }

  return result
}

async function cases(tx: Transaction, q: Query, ref?: string) {
  const { teamId, beforeCase, caseState } = q
  const { incidents, notifications } = adminStore()
  const opts = { session: tx.session }
  const scope = teamId ? { teamId } : {}
  const state: { state?: 'resolved' | { $ne: 'resolved' } } = {}

  if (caseState === 'resolved') state.state = 'resolved'
  else if (caseState !== 'all') state.state = { $ne: 'resolved' }
  const cursor = beforeCase
    ? {
        $or: [
          { at: { $lt: new Date(beforeCase.at) } },
          { at: new Date(beforeCase.at), ref: { $lt: beforeCase.ref } },
        ],
      }
    : {}
  const rows = await incidents
    .find({ ...scope, ...state, ...cursor }, opts)
    .sort({ at: -1, ref: -1 })
    .limit(51)
    .toArray()
  const last = rows[49]
  const nextCase =
    rows.length > 50 && last ? { at: last.at.toISOString(), ref: last.ref } : undefined

  if (nextCase) rows.pop()

  if (ref && !rows.some((i) => i.ref === ref)) {
    const selected = await incidents.findOne({ ...scope, ref }, opts)

    if (selected) rows.unshift(selected)
  }
  const notices = await notifications
    .find({ ...scope, ref: { $in: rows.map((r) => r.ref) } }, opts)
    .toArray()

  const items: CaseRow[] = rows.map((i) => ({
    ref: i.ref,
    kind: i.kind,
    ...(i.teamId === GLOBAL ? {} : { teamId: i.teamId, userId: i.userId }),
    at: i.at.toISOString(),
    state: i.state,
    revision: i.revision,
    reason: i.reason,
    trigger: i.trigger,
    lastSuccess: i.lastSuccess?.toISOString(),
    generation: i.generation,
    allocationId: i.allocationId,
    operation: i.operationId ? opRef(i.operationId) : undefined,
    next: i.next,
    updated: i.updated?.toISOString(),
    notices: notices
      .filter((n) => n.ref === i.ref && n.teamId === i.teamId && n.userId === i.userId)
      .map((n) => ({ at: n.at.toISOString(), kind: n.kind, state: n.state })),
  }))

  const ticket = items.find((item) => item.ref === ref)

  if (ticket?.allocationId && ticket.teamId && ticket.generation) {
    const { userId, allocationId, generation } = ticket
    const interval = await cloudStore().intervals.findOne(
      { teamId: ticket.teamId, userId, allocationId, generation },
      opts,
    )

    if (interval)
      ticket.interval = {
        requested: interval.requestedAt.toISOString(),
        cutoff: interval.cutoff.toISOString(),
        stopped: interval.stoppedAt?.toISOString(),
        customerSeconds: interval.customerSeconds,
        supplierSeconds: interval.supplierSeconds,
      }
  }

  return { cases: items, nextCase }
}

async function history(tx: Transaction, q: Query) {
  const filter = {
    ...(q.teamId ? { teamId: q.teamId } : {}),
    ...(q.auditCase ? { caseRef: q.auditCase } : {}),
    ...(q.auditAction ? { action: q.auditAction } : {}),
    ...(q.before
      ? {
          $or: [
            { at: { $lt: new Date(q.before.at) } },
            { at: new Date(q.before.at), _id: { $lt: q.before.id } },
          ],
        }
      : {}),
  }
  const s = adminStore()
  const rows: History[] = []

  for (const collection of [s.audit, s.stops]) {
    const source = await collection
      .find(filter, { session: tx.session })
      .sort({ at: -1, _id: -1 })
      .limit(51)
      .toArray()

    for (const r of source)
      rows.push({
        id: r._id,
        at: r.at.toISOString(),
        outcome: r.outcome,
        actor: r.actor,
        action: r.action,
        teamId: r.teamId,
        caseRef: r.caseRef,
        reason: r.reason,
        subject: r.subject,
        before: r.before,
        after: r.after,
        code: r.code,
        independent: collection === s.stops,
      })
  }
  rows.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))

  return { audit: rows.slice(0, 50), moreAudit: rows.length > 50 }
}

export async function dashboard(tx: Transaction, who: Principal, q: Query): Promise<Dashboard> {
  const { teamId, matchedRef, match, operationId, list } = await select(tx, q)
  const detail = teamId
    ? await customer(tx, who.owner.userId, teamId, match, operationId)
    : undefined

  if (detail && !list.some((t) => t.id === teamId)) list.unshift(detail.team)
  const sessions = await adminStore()
    .sessions.find(
      {
        userId: who.owner.userId,
        epoch: who.owner.epoch,
        revoked: { $exists: false },
        expires: { $gt: tx.now },
        seen: { $gt: new Date(tx.now.getTime() - 1800_000) },
      },
      { session: tx.session },
    )
    .sort({ issued: -1 })
    .limit(50)
    .toArray()
  const result: Dashboard = {
    ...(await access(tx, who)),
    budget: await projectBudget(tx),
    credential: await credential(tx),
    at: tx.now.toISOString(),
    teams: list,
    detail,
    matchedRef,
    overview: await overview(
      tx,
      teamId,
      q.days ?? 14,
      detail?.members.map((m) => m.id),
    ),
    computers: await fleet(tx, teamId),
    ...(await cases(tx, { ...q, teamId }, matchedRef)),
    ...(await history(tx, { ...q, teamId })),
    sessions: sessions.map((s) => ({
      ref: s.ref,
      issued: s.issued.toISOString(),
      seen: s.seen.toISOString(),
      expires: s.expires.toISOString(),
      current: s.ref === who.session.ref,
    })),
    codes: who.owner.recovery.length,
    caps,
  }

  await audit(tx, {
    actor: 'owner',
    action: q.lookup ? 'lookup' : 'dashboard',
    ...(teamId ? { teamId } : {}),
    ...(matchedRef || q.auditCase ? { caseRef: matchedRef ?? q.auditCase } : {}),
  })

  return result
}
