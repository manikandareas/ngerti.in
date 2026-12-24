import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { currentMember } from '@/lib/entitlements/scope'

import type { Hold, Interval, Member, Run, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export async function managedStatus(tx: Transaction, seat: Seat, periodId: string) {
  const { runs, holds } = cloudStore()
  const { session, now } = tx
  const run = await runs.findOne(
    { ...seat, periodId, 'binding.payer': 'cloud' },
    { session, sort: { startedAt: -1 } },
  )

  if (!run || run.state === 'completed') return null
  const source = run.source ?? 'chat'
  const spent = run.spent

  if (run.state === 'active' && run.expiresAt > now && run.cutoff > now)
    return {
      active: { cutoff: run.cutoff.toISOString(), spent, source, sessionId: run.sessionId },
    }
  const last = await holds.findOne(
    { runId: run._id, teamId: seat.teamId, userId: seat.userId, periodId },
    { session, sort: { at: -1 } },
  )
  const ref = last?.supportRef ?? null

  // A lease timeout fences spend. It does not confirm a native stop.
  if (run.state === 'stop_requested' || run.state === 'active')
    return { stopped: { source, spent, reason: 'stopping' as const, ref } }

  const pending = last && ['pending', 'dispatching'].includes(last.state)
  const reason = pending ? ('usage_pending' as const) : (run.refusal ?? ('interrupted' as const))

  return { stopped: { source, spent, reason, ref } }
}

function activitySource(h: Hold, run: Run | undefined) {
  return h.unit === 'computer_seconds' ? ('computer' as const) : (run?.source ?? ('chat' as const))
}

function confirmedAt(h: Hold, interval: Interval | undefined) {
  return (interval?.stoppedAt ?? h.receipt?.at)?.toISOString() ?? null
}

function activityEntry(
  h: Hold,
  run: Run | undefined,
  interval: Interval | undefined,
  reversed: number,
) {
  return {
    id: h._id,
    ref: h.supportRef ?? null,
    source: activitySource(h, run),
    at: h.at.toISOString(),
    confirmedAt: confirmedAt(h, interval),
    unit: h.unit,
    state: h.state,
    pendingUntil: h.pendingUntil?.toISOString() ?? null,
    reserved: h.amount,
    charged: h.charged ?? null,
    released: h.charged === undefined ? 0 : h.amount - h.charged,
    reversed,
    seconds: interval?.customerSeconds ?? null,
    model: h.receipt?.model ?? null,
    usage: h.receipt?.usage ?? null,
  }
}

// Only measured intervals own Computer seconds. Never double count an interval
// on each model call, or infer usage from the duration of a chat.
export function cloudActivity(member: Member, periodId: string, cursor?: string) {
  return cloudTransaction(async (tx) => {
    const { seat } = await currentMember(tx, member)
    const { periods, holds, runs, intervals, journal } = cloudStore()
    const opts = { session: tx.session }
    const scope = { ...member, periodId }
    const period = await periods.findOne({ ...seat, _id: periodId }, opts)
    const last = cursor && period ? await holds.findOne({ ...scope, _id: cursor }, opts) : null

    if (!period || (cursor && !last)) return { entries: [], next: null }

    const before = last
      ? { $or: [{ at: { $lt: last.at } }, { at: last.at, _id: { $lt: last._id } }] }
      : {}
    const rows = await holds
      .find({ ...scope, ...before }, opts)
      .sort({ at: -1, _id: -1 })
      .limit(51)
      .toArray()
    const page = rows.slice(0, 50)
    const sources = await runs
      .find({ ...scope, _id: { $in: page.flatMap((h) => (h.runId ? [h.runId] : [])) } }, opts)
      .toArray()
    const times = await intervals
      .find({ ...member, holdId: { $in: page.filter((h) => !h.runId).map((h) => h._id) } }, opts)
      .toArray()
    const debits = await journal
      .find({ ...scope, kind: 'debit', operationId: { $in: page.map((h) => h.operationId) } }, opts)
      .toArray()
    const corrections = await journal
      .find({ ...scope, kind: 'reverse', sourceId: { $in: debits.map((d) => d._id) } }, opts)
      .toArray()

    const reversed = new Map<string, number>()

    for (const { sourceId, amount } of corrections) {
      if (sourceId) reversed.set(sourceId, (reversed.get(sourceId) ?? 0) + amount)
    }

    return {
      entries: page.map((h) => {
        const run = sources.find((r) => r._id === h.runId)
        const interval = times.find((t) => t.holdId === h._id)
        const debit = debits.find((d) => d.operationId === h.operationId)

        return activityEntry(h, run, interval, debit ? (reversed.get(debit._id) ?? 0) : 0)
      }),
      next: rows.length > 50 ? (page.at(-1)?._id ?? null) : null,
    }
  })
}
