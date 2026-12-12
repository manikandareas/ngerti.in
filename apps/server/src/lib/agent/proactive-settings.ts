import { isValidTimeZone } from '@/lib/cron'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { ensureChief } from './chief-setup'
import { isPrivateBot, liveChief, ownerKey, proactiveOwners } from './chief-store'
import { agentConversations } from './db/shared'
import {
  isActiveHours,
  localClock,
  nextActiveSlot,
  PROACTIVE_DEDUPE_PREFIX,
  PROACTIVE_INTERVAL_SECONDS,
} from './proactive'
import { proactiveDeliveries, proactiveReports } from './proactive-store'
import { agentTriggers } from './trigger-db'

import type { Audience } from './chief-store'
import type { ActiveHours } from './proactive'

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
    notificationWarning: Boolean(await proactiveDeliveries().findOne(
      {
        ...scope,
        state: 'persisted',
        announcedAt: { $exists: false },
        announcementAttempts: { $gte: 4 },
      },
      { projection: { _id: 1 } },
    )),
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

export async function setOwnerSchedule(
  scope: Audience,
  input: {
    expectedRevision: number
    timeZone?: string
    activeHours?: ActiveHours
  },
  source: 'owner' | 'browser' = 'owner',
) {
  const now = new Date()

  await withTransaction(async (session) => {
    const owner = await proactiveOwners().findOne(
      {
        _id: ownerKey(scope),
        revision: input.expectedRevision,
        ...(source === 'browser' ? { zoneSource: 'default' as const } : {}),
      },
      { session },
    )

    if (!owner) {
      if (source === 'browser') return
      throw new AppError(
        409,
        'settings_changed',
        'Communication hours changed. Refresh and try again.',
      )
    }
    const timeZone = input.timeZone ?? owner.timeZone
    const activeHours = input.activeHours ?? owner.activeHours

    if (!isValidTimeZone(timeZone) || !isActiveHours(activeHours))
      throw new AppError(
        400,
        'invalid_request',
        'Choose a valid IANA time zone and different start and end hours.',
      )
    const oldDay = localClock(now, owner.timeZone).day
    const day = localClock(now, timeZone).day
    // Carry existing charges across the edit. Also count receipts already on the
    // destination's local date when travelling back across a day boundary.
    let spent = owner.budget && [oldDay, day].includes(owner.budget.day) ? owner.budget.spent : 0
    let briefed = owner.briefingDay === oldDay || owner.briefingDay === day

    if (owner.timeZone !== timeZone) {
      const recent = await proactiveDeliveries()
        .find(
          {
            teamId: scope.teamId,
            ownerId: scope.ownerId,
            state: 'persisted',
            kind: { $in: ['digest', 'normal'] },
            $or: [{ persistedAt: { $gte: new Date(now.getTime() - 26 * 3600_000) } }, { day }],
          },
          { session, projection: { persistedAt: 1, day: 1, kind: 1 } },
        )
        .toArray()
      const today = recent.filter(
        (item) =>
          item.day === day ||
          (item.persistedAt && localClock(item.persistedAt, timeZone).day === day),
      )

      spent = Math.max(spent, today.filter((item) => item.kind === 'normal').length)
      briefed ||= today.some((item) => item.kind === 'digest')
    }
    const updated = await proactiveOwners().updateOne(
      {
        _id: ownerKey(scope),
        revision: input.expectedRevision,
      },
      {
        $set: {
          timeZone,
          activeHours,
          zoneSource: source,
          ...(source === 'owner' ? { differingSchedules: false } : {}),
          budget: { ...owner.budget, day, spent },
          ...(briefed ? { briefingDay: day } : {}),
        },
        $inc: { revision: 1 },
      },
      { session },
    )

    if (!updated.matchedCount)
      throw new AppError(
        409,
        'settings_changed',
        'Communication hours changed. Refresh and try again.',
      )
    // Reassess deferred rows against the changed local opening without disturbing a fixed claim.
    await proactiveReports().updateMany(
      {
        teamId: scope.teamId,
        ownerId: scope.ownerId,
        status: 'pending',
        forBriefing: true,
      },
      { $min: { eligibleAt: now } },
      { session },
    )
    await agentTriggers().updateMany(
      {
        userId: scope.ownerId,
        teamId: scope.teamId,
        dedupeKey: { $regex: `^${PROACTIVE_DEDUPE_PREFIX}` },
        enabled: true,
        heartbeatRun: { $exists: false },
        heartbeatRequested: { $ne: true },
        'proactive.wake': { $exists: false },
      },
      {
        $set: {
          heartbeatNextAt: nextActiveSlot(now, PROACTIVE_INTERVAL_SECONDS, activeHours, timeZone),
        },
      },
      { session },
    )
  })
}
