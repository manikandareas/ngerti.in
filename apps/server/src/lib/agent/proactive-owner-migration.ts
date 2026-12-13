import { createHash } from 'node:crypto'
import { withTransaction } from '@/lib/db'
import { isPrivateBot, ownerKey, proactiveOwners } from './chief-store'
import { agentConversations } from './db/shared'
import {
  localClock,
  NORMAL_DAILY_BUDGET,
  PROACTIVE_DEDUPE_PREFIX,
  PROACTIVE_INSTRUCTIONS,
  proactiveDedupeKey,
} from './proactive'
import { newReport, safeSummary } from './proactive-report-content'
import { proactiveReports } from './proactive-store'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { writeTrigger } from './trigger-history'
import type { Audience } from './chief-store'

const oldTemplate = '26015bd5aa3c917b52e1cf91e7341302cfd9537b7d68d7a0fb7c87f0041a7a2e'

export const legacyScope = ({ ownerId, teamId }: Audience) => ({
  teamId,
  userId: ownerId,
  dedupeKey: { $regex: `^${PROACTIVE_DEDUPE_PREFIX}` },
})

/** The owner version fences admission. The queue import and writer switch commit together. */
export async function migrateProactiveOwner(scope: Audience) {
  const _id = ownerKey(scope)

  await withTransaction(async (session) => {
    const owner = await proactiveOwners().findOne({ _id, deliveryVersion: 1 }, { session })

    if (!owner || owner.status === 'needs_selection') return
    const triggers = await agentTriggers().find(legacyScope(owner), { session }).toArray()
    const { workspaceGoals } = await import('./workspace-goal-context')

    if (
      triggers.some((t) => t.heartbeatRun) ||
      (await workspaceGoals().findOne(
        {
          teamId: owner.teamId,
          ownerId: owner.ownerId,
          startedBy: 'bot',
          inFlight: { $exists: true },
        },
        { session },
      ))
    )
      return
    // A draining legacy run may spend a slot after the first setup attempt.
    const day = localClock(new Date(), owner.timeZone).day
    const spent = triggers.reduce(
      (n, row) => n + (row.proactive?.day?.day === day ? (row.proactive.day.normal ?? 0) : 0),
      0,
    )
    const briefed = triggers.some((row) =>
      row.proactive?.topics?.some((topic) => topic.key === `digest:${day}`),
    )

    for (const trigger of triggers) {
      const { targetSessionId: sessionId, proactive } = trigger

      if (!sessionId || !proactive || trigger.dedupeKey !== proactiveDedupeKey(sessionId)) continue
      const bot = await agentConversations().findOne({ sessionId }, { session })
      const verified = isPrivateBot(bot, owner)
      const triggerId = trigger._id.toHexString()

      for (const [index, item] of (proactive.digest ?? []).entries()) {
        const occurrence = [triggerId, index, item.at.getTime()].join(':')
        const row = newReport(
          { ...scope, sessionId },
          `legacy:${triggerId}`,
          occurrence,
          'legacy',
          {
            priority: 'digest',
            topic_key: `legacy:${occurrence}`,
            summary: await safeSummary(item.text),
          },
          { triggerId },
          item.at,
        )

        if (!verified || !row.summary) {
          row.status = 'quarantined'
          delete row.summary
        }
        await proactiveReports().updateOne(
          { _id: row._id },
          { $setOnInsert: row },
          { upsert: true, session },
        )
      }
      for (const item of proactive.topics ?? []) {
        if (item.key.startsWith('digest:')) continue
        const row = newReport(
          { ...scope, sessionId },
          `legacy:${triggerId}`,
          `${triggerId}:${String(item.at.getTime())}`,
          'legacy',
          {
            priority: item.priority,
            topic_key: item.key,
            summary: item.summary ?? '',
            change: item.change,
          },
          { triggerId },
          item.at,
        )

        row.status = 'delivered'
        row.deliveredAt = item.at
        delete row.summary
        await proactiveReports().updateOne(
          { _id: row._id },
          { $setOnInsert: row },
          { upsert: true, session },
        )
      }
      const generated =
        createHash('sha256').update(trigger.messageTemplate).digest('hex') === oldTemplate

      const after = {
        ...trigger,
        messageTemplate: generated ? PROACTIVE_INSTRUCTIONS : trigger.messageTemplate,
      }

      delete after.timeZone
      const changed = generated || trigger.timeZone !== undefined
      const migrated = await writeTrigger(
        { before: trigger, after, by: { actorId: 'system', via: 'proactive_migration' } },
        async (transaction) => {
          const result = await agentTriggers().updateOne(
            {
              _id: trigger._id,
              ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
              heartbeatRun: { $exists: false },
            },
            {
              $unset: {
                'proactive.digest': '',
                'proactive.day.normal': '',
                'proactive.day.urgent': '',
                'proactive.activeHours': '',
                'proactive.lastSignalWakeAt': '',
                timeZone: '',
              },
              $set: {
                ...(generated ? { messageTemplate: PROACTIVE_INSTRUCTIONS } : {}),
                ...(proactive.lastSignalWakeAt
                  ? { 'proactive.lastWake.info': proactive.lastSignalWakeAt }
                  : {}),
              },
              ...(changed ? { $inc: { configRevision: 1 } } : {}),
            },
            { session: transaction },
          )

          return result.matchedCount > 0
        },
        session,
      )

      if (!migrated) throw new Error('The proactive Routine changed during migration')
    }
    await proactiveOwners().updateOne(
      { _id, deliveryVersion: 1 },
      {
        $set: {
          deliveryVersion: 2,
          budget: { day, spent: Math.min(spent, NORMAL_DAILY_BUDGET) },
          ...(briefed ? { briefingDay: day } : {}),
        },
      },
      { session },
    )
  })
}
