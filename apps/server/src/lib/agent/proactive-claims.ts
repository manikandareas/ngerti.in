import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'

import { liveChief, ownerKey, proactiveOwners } from './chief-store'
import { localClock, proactiveRoutineFilter, withinActiveHours } from './proactive'
import { nextOpening, policy } from './proactive-policy'
import { proactiveDeliveries, proactiveReports } from './proactive-store'
import { agentTriggers } from './trigger-db'

import type { Audience } from './chief-store'
import type { Delivery, DeliveryKind, StoredReport } from './proactive-store'
import type { ClientSession } from 'mongodb'

export const LEASE_MS = 90_000
export const scopeOf = ({ teamId, ownerId }: Audience) => ({ teamId, ownerId })
export const reservation = (kind: DeliveryKind) =>
  kind === 'normal' ? 'normalReservation' : kind === 'digest' ? 'briefingReservation' : undefined

export async function classify(
  owner: NonNullable<Awaited<ReturnType<typeof liveChief>>>['owner'],
  row: StoredReport,
  now: Date,
  session: ClientSession,
) {
  const source = { ...scopeOf(row), sourceBotId: row.sourceBotId, topic: row.topic }

  if (row.kind === 'watch' || row.kind === 'goal') {
    // A late receipt from an already announced turn joins the next briefing.
    const priorNotice = await proactiveReports().findOne(
      {
        ...scopeOf(row),
        sourceBotId: row.sourceBotId,
        streamId: row.streamId,
        kind: { $in: ['watch', 'goal'] },
        status: { $in: ['claimed', 'delivered'] },
        _id: { $ne: row._id },
      },
      { session, projection: { _id: 1 } },
    )

    if (priorNotice) {
      const clock = localClock(now, owner.timeZone)

      return row.forBriefing &&
        owner.briefingDay !== clock.day &&
        withinActiveHours(clock, owner.activeHours)
        ? 'digest'
        : 'defer'
    }
  }
  const prior = await proactiveReports().findOne(
    {
      ...source,
      status: 'delivered',
      _id: { $ne: row._id },
    },
    { session, sort: { deliveredAt: -1 } },
  )
  const feedback =
    row.priority === 'urgent' &&
    Boolean(
      await agentTriggers().findOne(
        {
          ...proactiveRoutineFilter(row.teamId, row.ownerId, row.sourceBotId),
          'proactive.notUrgent.key': row.topic,
        },
        { session, projection: { _id: 1 } },
      ),
    )

  return policy(owner, row, prior ?? undefined, now, feedback)
}

/** Serialize selection on the audience, not the runtime. No provider work in this transaction. */
export async function claimBatch(audience: Audience, now: Date, mode: 'all' | 'immediate' = 'all') {
  const scope = scopeOf(audience)
  const id = randomUUID()
  let claim: Delivery | undefined

  await withTransaction(async (session) => {
    claim = undefined
    const binding = await liveChief(scope, session)

    if (!binding || binding.owner.deliveryVersion !== 2) return
    const { owner, bot, dm } = binding
    const base = { ...scope, status: 'pending' as const, eligibleAt: { $lte: now } }
    const reports = proactiveReports()
    const immediate = await reports
      .find({ ...base, $or: [{ manual: true }, { priority: 'urgent' }] }, { session })
      .sort({ createdAt: 1 })
      .limit(50)
      .toArray()
    const rows =
      mode === 'immediate'
        ? immediate
        : [
            ...immediate,
            ...(await reports
              .find({ ...base, manual: { $ne: true }, priority: { $ne: 'urgent' } }, { session })
              .sort({ createdAt: 1 })
              .limit(100)
              .toArray()),
          ]

    if (!rows.length) return
    const clock = localClock(now, owner.timeZone)
    const selected = new Map<DeliveryKind, StoredReport[]>()
    const deferred: string[] = []

    for (const row of rows) {
      if ((row.kind === 'watch' || row.kind === 'goal') && !row.manual) {
        const open = await agentTriggers().findOne(
          {
            ...proactiveRoutineFilter(row.teamId, row.ownerId, row.sourceBotId),
            'heartbeatRun.streamId': row.streamId,
          },
          { session, projection: { _id: 1 } },
        )

        if (open) continue
      }
      // A pending retry for this incident is not evidence that it reached the owner.
      if (
        !row.manual &&
        (await reports.findOne(
          {
            ...scope,
            status: 'claimed',
            sourceBotId: row.sourceBotId,
            topic: row.topic,
          },
          { session, projection: { _id: 1 } },
        ))
      )
        continue
      const result = await classify(owner, row, now, session)

      if (result === 'suppress') {
        await reports.updateOne(
          { _id: row._id, status: 'pending' },
          {
            $set: { status: 'suppressed' },
            $unset: { summary: '' },
          },
          { session },
        )
        continue
      }
      if (result === 'defer') {
        deferred.push(row._id)
        continue
      }
      const bucket = selected.get(result) ?? []

      if (!bucket.some((prev) => prev.sourceBotId === row.sourceBotId && prev.topic === row.topic))
        bucket.push(row)
      selected.set(result, bucket)
    }
    if (deferred.length)
      await reports.updateMany(
        { ...scope, _id: { $in: deferred }, status: 'pending' },
        {
          $set: { eligibleAt: nextOpening(owner, now), forBriefing: true },
        },
        { session },
      )
    let kind = (['urgent', 'manual', 'digest', 'receipt', 'normal'] as const).find(
      (k) =>
        (mode !== 'immediate' || k === 'urgent' || k === 'manual') &&
        selected.has(k) &&
        !(k === 'normal' && owner.normalReservation) &&
        !(k === 'digest' && owner.briefingReservation),
    )

    if (!kind) return
    let batch = selected.get(kind)!

    if (kind === 'urgent' || kind === 'manual' || kind === 'receipt') {
      const streamId = batch[0]!.streamId

      batch = batch.filter((row) => row.streamId === streamId)
      const related = await reports
        .find(
          {
            ...scope,
            streamId,
            sourceBotId: batch[0]!.sourceBotId,
            status: 'pending',
            kind: { $in: ['goal', 'watch'] },
          },
          { session },
        )
        .toArray()

      for (const item of related) if (!batch.some((row) => row._id === item._id)) batch.push(item)
      // Only independently eligible findings can share a notice. Charge the
      // ordinary slot for that post, preserving cooldowns and quiet hours.
      if (kind === 'receipt' && !owner.normalReservation) {
        const normal = selected
          .get('normal')
          ?.filter((row) => row.streamId === streamId && row.sourceBotId === batch[0]!.sourceBotId)

        if (normal?.length) {
          batch.push(...normal)
          kind = 'normal'
        }
      }
    } else if (kind === 'digest') {
      batch.push(...(selected.get('receipt') ?? []))
    }
    const reportIds = batch.map((row) => row._id)
    const slot = reservation(kind)
    const locked = await proactiveOwners().updateOne(
      {
        _id: owner._id,
        revision: owner.revision,
        chiefRevision: owner.chiefRevision,
        ...(slot ? { [slot]: { $exists: false } } : {}),
      },
      { $set: { selectionNonce: id, checkedAt: now, ...(slot ? { [slot]: id } : {}) } },
      { session },
    )

    if (!locked.matchedCount) throw new Error('Audience changed during selection')
    const updated = await reports.updateMany(
      { ...scope, _id: { $in: reportIds }, status: 'pending' },
      {
        $set: { status: 'claimed', deliveryId: id },
      },
      { session },
    )

    if (updated.matchedCount !== reportIds.length) throw new Error('Report claim changed')
    claim = {
      _id: id,
      ...scope,
      messageId: `briefing-${id}`,
      reportIds,
      kind,
      day: clock.day,
      revision: owner.revision,
      chiefRevision: owner.chiefRevision,
      dmChannelId: dm.sessionId,
      chiefBotId: bot.sessionId,
      state: 'claimed',
      leaseToken: randomUUID(),
      leaseUntil: new Date(now.getTime() + LEASE_MS),
      createdAt: now,
      attempts: 1,
      retryAt: now,
    }
    await proactiveDeliveries().insertOne(claim, { session })
  })

  return claim
}

export async function reclaimBatch(now: Date) {
  return proactiveDeliveries().findOneAndUpdate(
    {
      state: 'claimed',
      leaseUntil: { $lte: now },
      retryAt: { $lte: now },
    },
    {
      $set: { leaseToken: randomUUID(), leaseUntil: new Date(now.getTime() + LEASE_MS) },
      $inc: { attempts: 1 },
    },
    { sort: { retryAt: 1 }, returnDocument: 'after' },
  )
}

export async function releaseBatch(batch: Delivery, session: ClientSession, now: Date) {
  const result = await proactiveDeliveries().updateOne(
    {
      _id: batch._id,
      state: 'claimed',
      leaseToken: batch.leaseToken,
    },
    { $set: { state: 'cancelled' } },
    { session },
  )

  if (!result.matchedCount) return
  await proactiveReports().updateMany(
    { ...scopeOf(batch), deliveryId: batch._id, status: 'claimed' },
    { $set: { status: 'pending', eligibleAt: now }, $unset: { deliveryId: '' } },
    { session },
  )
  const slot = reservation(batch.kind)

  if (slot)
    await proactiveOwners().updateOne(
      { _id: ownerKey(batch), [slot]: batch._id },
      { $unset: { [slot]: '' } },
      { session },
    )
}
