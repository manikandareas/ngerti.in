import { ensureChief } from './chief-binding'
import { isPrivateBot, liveChief } from './chief-store'
import { agentConversations } from './db/shared'
import { proactiveDeliveries } from './proactive-store'
import type { Audience } from './chief-store'
import type { ActiveHours } from './proactive'

import { setOwnerSchedule } from './proactive-schedule'

export async function proactiveView(
  scope: Audience,
  preference: { timeZone?: string; locale?: string } = {},
) {
  const existing = await ensureChief(scope, preference)
  const binding = await liveChief(scope)
  const owner = binding?.owner ?? existing
  const bots = await agentConversations()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.ownerId,
        avatar: { $exists: true },
        kind: { $exists: false },
        parentSessionId: { $exists: false },
        archivedAt: { $exists: false },
        generalAccess: 'none',
      },
      {
        projection: {
          teamId: 1,
          userId: 1,
          sessionId: 1,
          title: 1,
          avatar: 1,
          generalAccess: 1,
          participantIds: 1,
          external: 1,
        },
      },
    )
    .sort({ title: 1, sessionId: 1 })
    .toArray()

  return {
    status: !binding
      ? owner.status === 'needs_selection'
        ? 'needs_selection'
        : 'repair'
      : binding.bot.botOnboarding === 'pending' || !binding.bot.runtimeId
        ? 'setup'
        : 'ready',
    chiefRevision: owner.chiefRevision,
    revision: owner.revision,
    ...(binding && (binding.bot.botOnboarding === 'pending' || !binding.bot.runtimeId)
      ? {
          setupRuntimeId: binding.bot.runtimeId,
          setupConnectionId: binding.bot.providerConnectionId,
        }
      : {}),
    chiefBotId: binding?.bot.sessionId,
    chiefName: binding?.bot.title,
    dmChannelId: binding?.dm.sessionId,
    timeZone: owner.timeZone,
    activeHours: owner.activeHours,
    deliveryWarning: Boolean(owner.deliveryWarning) || !binding,
    notificationWarning: Boolean(
      await proactiveDeliveries().findOne(
        {
          ...scope,
          state: 'persisted',
          announcedAt: { $exists: false },
          announcementAttempts: { $gte: 4 },
        },
        { projection: { _id: 1 } },
      ),
    ),
    differingSchedules: owner.differingSchedules ?? false,
    candidates: bots
      .filter((bot) => isPrivateBot(bot, scope) && bot.sessionId !== binding?.bot.sessionId)
      .map(({ sessionId, title }) => ({ sessionId, title })),
  }
}

export async function patchProactiveSettings(
  scope: Audience,
  input: {
    expectedRevision: number
    timeZone?: string
    activeHours?: ActiveHours
  },
) {
  await ensureChief(scope)
  await setOwnerSchedule(scope, input)

  return proactiveView(scope)
}

export { setOwnerSchedule } from './proactive-schedule'
