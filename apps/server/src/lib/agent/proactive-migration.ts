import { createHash } from 'node:crypto'

import { withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { isPrivateBot, isPrivateDestination, ownerKey, proactiveOwners } from './chief-store'
import { agentConversations } from './db/shared'
import {
  localClock,
  NORMAL_DAILY_BUDGET,
  PROACTIVE_DEDUPE_PREFIX,
  PROACTIVE_INSTRUCTIONS,
  proactiveDedupeKey,
} from './proactive'
import { newReport, safeSummary } from './proactive-reports'
import { proactiveReports } from './proactive-store'
import { agentTriggers, triggerConfigRevisionFilter } from './trigger-db'
import { writeTrigger } from './trigger-history'

import type { Audience } from './chief-store'

const oldTemplate = '26015bd5aa3c917b52e1cf91e7341302cfd9537b7d68d7a0fb7c87f0041a7a2e'
const legacyScope = ({ ownerId, teamId }: Audience) => ({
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
    const { workspaceGoals } = await import('./workspace-goals')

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

/** Read-only by default. No private names, message contents, source IDs or tokens in the inventory. */
export async function backfillProactiveOwners(apply = false) {
  const { workspaceGoals } = await import('./workspace-goals')
  const identities = new Map<string, Set<string>>()
  const totals = {
    accountsWithConflictingChiefs: 0,
    unsafeBots: 0,
    memberships: 0,
    missing: 0,
    single: 0,
    multiple: 0,
    archived: 0,
    unsafeDestinations: 0,
    missingRuntime: 0,
    differingSchedules: 0,
    pendingItems: 0,
    activeRuns: 0,
    ready: 0,
    held: 0,
  }

  for await (const team of teams().find({ deletedAt: { $exists: false } })) {
    for (const member of team.members) {
      if (member.deletedAt) continue
      const scope = { teamId: team._id.toHexString(), ownerId: member.userId.toHexString() }
      const filter = { teamId: scope.teamId, userId: scope.ownerId }
      const bots = await agentConversations()
        .find({ ...filter, isChiefOfStaff: true })
        .toArray()
      const valid = bots.filter((bot) => isPrivateBot(bot, scope))
      const ids = identities.get(scope.ownerId) ?? new Set<string>()

      for (const bot of valid) ids.add(bot.chiefIdentityId ?? bot.sessionId)
      identities.set(scope.ownerId, ids)
      totals.unsafeBots += bots.filter((bot) => !bot.archivedAt && !isPrivateBot(bot, scope)).length
      totals.memberships++
      totals[valid.length === 0 ? 'missing' : valid.length === 1 ? 'single' : 'multiple']++
      totals.archived += bots.filter((bot) => Boolean(bot.archivedAt)).length
      for (const bot of valid) {
        if (!bot.runtimeId) totals.missingRuntime++
        const chats = await agentConversations()
          .find({ ...filter, kind: 'channel', agentSessionIds: bot.sessionId })
          .toArray()

        if (!chats.some((dm) => isPrivateDestination(dm, scope, bot.sessionId)))
          totals.unsafeDestinations++
      }
      const rows = await agentTriggers().find(legacyScope(scope)).toArray()

      if (new Set(rows.map((t) => JSON.stringify([t.timeZone, t.proactive?.activeHours]))).size > 1)
        totals.differingSchedules++
      totals.pendingItems += rows.reduce((n, row) => n + (row.proactive?.digest?.length ?? 0), 0)
      totals.activeRuns += rows.filter((t) => t.heartbeatRun).length
      totals.activeRuns += await workspaceGoals().countDocuments({
        ...scope,
        startedBy: 'bot',
        inFlight: { $exists: true },
      })
      if (apply) {
        const { ensureChief } = await import('./chief-setup')
        const owner = await ensureChief(scope)

        if (owner.deliveryVersion === 2 && owner.dmChannelId) totals.ready++
        else totals.held++
      }
    }
  }
  totals.accountsWithConflictingChiefs = [...identities.values()].filter(
    (ids) => ids.size > 1,
  ).length

  return totals
}
