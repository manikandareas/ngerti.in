import { teams } from '@/lib/identity/shared'
import { isPrivateBot, isPrivateDestination } from './chief-store'
import { agentConversations } from './db/shared'
import { agentTriggers } from './trigger-db'

import { legacyScope } from './proactive-owner-migration'

/** Read-only by default. No private names, message contents, source IDs or tokens in the inventory. */
export async function backfillProactiveOwners(apply = false) {
  const { workspaceGoals } = await import('./workspace-goal-context')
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

export { migrateProactiveOwner } from './proactive-owner-migration'
