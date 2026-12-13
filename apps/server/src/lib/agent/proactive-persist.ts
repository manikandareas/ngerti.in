import { withTransaction } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'

import { ensureChief } from './chief-binding'
import { chiefSelections, liveChief, proactiveOwners } from './chief-store'
import { appendPrivateBriefing } from './db/briefings'
import { withTranscriptWriteLock } from './db/transcript-write-lock'
import {
  localClock,
  NORMAL_DAILY_BUDGET,
  proactiveRoutineFilter,
  withinActiveHours,
} from './proactive'
import { reportSource } from './proactive-access'
import { classify, releaseBatch, reservation, scopeOf } from './proactive-claims'
import { formatBriefing } from './proactive-policy'
import { proactiveDeliveries, proactiveReports } from './proactive-store'
import { agentTriggers } from './trigger-db'

import type { Delivery, StoredReport } from './proactive-store'

/** Re-resolve the current private destination even when the old one is still perfectly readable. */
export async function persistBatch(batch: Delivery, now = new Date()) {
  const began = Date.now()
  const leaseClock = () => new Date(now.getTime() + Date.now() - began)
  const scope = scopeOf(batch)
  const ownerId = batch.ownerId

  if (!(await getTeamMembership(ownerId, batch.teamId)))
    throw new Error('Owner membership unavailable')
  let committed = false

  for (let attempt = 0; attempt < 3; attempt++) {
    const target = await ensureChief(scope)

    if (!target.dmChannelId || target.deliveryVersion !== 2)
      throw new Error('Private binding unavailable')
    let moved = false

    await withTranscriptWriteLock(target.dmChannelId, ownerId, () =>
      withTransaction(async (session) => {
        committed = false
        moved = false
        const fence = {
          _id: batch._id,
          leaseToken: batch.leaseToken,
          state: 'claimed' as const,
          leaseUntil: { $gt: leaseClock() },
        }

        if (!(await proactiveDeliveries().findOne(fence, { session }))) return
        const binding = await liveChief(scope, session)

        if (!binding || binding.dm.sessionId !== target.dmChannelId) {
          moved = true

          return
        }
        const { owner, bot, dm } = binding
        const clock = localClock(now, owner.timeZone)
        const spend = owner.budget?.day === clock.day ? owner.budget.spent : 0
        const slot = reservation(batch.kind)
        const immediate = batch.kind === 'urgent' || batch.kind === 'manual'

        if (
          owner.deliveryVersion !== 2 ||
          (slot && owner[slot] !== batch._id) ||
          (!immediate && !withinActiveHours(clock, owner.activeHours)) ||
          (batch.kind === 'normal' && spend >= NORMAL_DAILY_BUDGET) ||
          (batch.kind === 'digest' && owner.briefingDay === clock.day)
        ) {
          await releaseBatch(batch, session, now)

          return
        }
        const reports = proactiveReports()
        const assigned = {
          ...scope,
          _id: { $in: batch.reportIds },
          status: 'claimed' as const,
          deliveryId: batch._id,
        }
        const rows = await reports
          .find(assigned, { session })
          .sort({ createdAt: 1, _id: 1 })
          .toArray()

        if (rows.length !== batch.reportIds.length) throw new Error('Incomplete delivery claim')
        // Older claims may have swept an unrelated, deferred finding into a free notice.
        if (
          batch.kind === 'receipt' &&
          rows.some((row) => row.kind !== 'watch' && row.kind !== 'goal')
        ) {
          await releaseBatch(batch, session, now)

          return
        }
        const items: { row: StoredReport; name: string }[] = []

        for (const row of rows) {
          const source = await reportSource(row, now, session)

          if (!source) {
            await reports.updateOne(
              { _id: row._id },
              {
                $set: { status: 'quarantined' },
                $unset: { summary: '', deliveryId: '' },
              },
              { session },
            )
            continue
          }
          if (batch.kind === 'urgent' && row.kind === 'finding') {
            const current = await classify(owner, row, now, session)

            if (current !== 'urgent') {
              if (current === 'suppress')
                await reports.updateOne(
                  { _id: row._id },
                  {
                    $set: { status: 'suppressed' },
                    $unset: { summary: '', deliveryId: '' },
                  },
                  { session },
                )
              await releaseBatch(batch, session, now)

              return
            }
          }
          items.push({ row, name: source.title })
        }
        if (!items.length) {
          await releaseBatch(batch, session, now)

          return
        }
        const message = formatBriefing(items, batch.kind, owner.locale)
        const selected = await chiefSelections().updateOne(
          {
            _id: ownerId,
            chiefRevision: owner.chiefRevision,
            'identity.id': bot.chiefIdentityId,
          },
          { $set: { checkedAt: now, lastDeliveryId: batch._id } },
          { session },
        )
        const charged = await proactiveOwners().updateOne(
          {
            _id: owner._id,
            revision: owner.revision,
            chiefRevision: owner.chiefRevision,
            dmChannelId: dm.sessionId,
            chiefBotId: bot.sessionId,
            deliveryVersion: 2,
            ...(slot ? { [slot]: batch._id } : {}),
          },
          {
            $set: {
              checkedAt: now,
              deliveryWarning: false,
              ...(batch.kind === 'normal' &&
              items.some(({ row }) => row.kind !== 'watch' && row.kind !== 'goal')
                ? { budget: { day: clock.day, spent: spend + 1, lastAt: now } }
                : {}),
              ...(batch.kind === 'digest' ? { briefingDay: clock.day, briefingAt: now } : {}),
            },
            ...(slot ? { $unset: { [slot]: '' } } : {}),
          },
          { session },
        )

        if (!selected.matchedCount || !charged.matchedCount) throw new Error('Chief changed')
        await appendPrivateBriefing(dm, bot, batch.messageId, message, now, session)
        const reportIds = items.map((item) => item.row._id)

        await reports.updateMany(
          { ...assigned, _id: { $in: reportIds } },
          {
            $set: { status: 'delivered', deliveredAt: now },
            $unset: { summary: '' },
          },
          { session },
        )
        for (const { row } of items) {
          if (row.kind !== 'finding') continue
          const urgent = batch.kind === 'urgent'

          // A scheduled finding can arrive after its check has already settled.
          if (row.checkId)
            await agentTriggers().updateOne(
              {
                ...proactiveRoutineFilter(row.teamId, row.ownerId, row.sourceBotId),
                lastCheckId: row.checkId,
              },
              { $inc: { lastCheckDelivered: 1 }, $set: { lastCheckChannel: dm.sessionId } },
              { session },
            )

          await agentTriggers().updateOne(
            proactiveRoutineFilter(row.teamId, row.ownerId, row.sourceBotId),
            {
              $push: {
                'proactive.topics': {
                  $each: [
                    {
                      key: row.topic,
                      at: now,
                      priority: urgent ? 'urgent' : 'normal',
                      ...(row.change ? { change: row.change } : {}),
                      ...(urgent && row.summary ? { summary: row.summary.slice(0, 180) } : {}),
                    },
                  ],
                  $slice: -50,
                },
              },
            },
            { session },
          )
        }
        const receipt = await proactiveDeliveries().updateOne(
          { ...fence, leaseUntil: { $gt: leaseClock() } },
          {
            $set: {
              state: 'persisted',
              reportIds,
              persistedAt: now,
              activitySeq: (dm.activitySeq ?? 0) + 1,
              revision: owner.revision,
              chiefRevision: owner.chiefRevision,
              chiefBotId: bot.sessionId,
              dmChannelId: dm.sessionId,
              day: clock.day,
            },
          },
          { session },
        )

        if (!receipt.matchedCount) throw new Error('Stale delivery lease')
        committed = true
      }),
    )
    if (!moved) return committed
  }
  throw new Error('Binding under repair')
}
