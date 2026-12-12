import { isValidTimeZone } from '@/lib/cron'
import { getMyTeams } from '@/lib/identity/teams'

import { botAvatarSchema, derivedAvatar } from './bot-avatars'
import { chiefSelections, isPrivateBot, ownerKey } from './chief-store'
import { emptyCredentialSelection } from './db/empty-credential-selection'
import { pushTimelineEvent } from './db/participants'
import { agentConversations } from './db/shared'
import {
  DEFAULT_ACTIVE_HOURS,
  isActiveHours,
  localClock,
  PROACTIVE_DEDUPE_PREFIX,
} from './proactive'
import { agentTriggers } from './trigger-db'

import type { Audience, ChiefSelection, OwnerSettings } from './chief-store'
import type { AgentConversation } from './db/shared'
import type { ClientSession } from 'mongodb'

export type Preferences = { timeZone?: string; locale?: string }
export function identityOf(bot: AgentConversation) {
  const id = bot.chiefIdentityId ?? bot.sessionId
  const avatar = botAvatarSchema.safeParse(bot.avatar)

  return { id, title: bot.title, avatar: avatar.success ? avatar.data : derivedAvatar(id) }
}

export async function initialSelection(
  scope: Audience,
  session: ClientSession,
  id: string,
): Promise<ChiefSelection> {
  const teams = await getMyTeams(scope.ownerId)
  const legacy = (
    await agentConversations()
      .find(
        {
          userId: scope.ownerId,
          teamId: { $in: teams.map((t) => t.id) },
          isChiefOfStaff: true,
          archivedAt: { $exists: false },
        },
        { session },
      )
      .toArray()
  ).filter((row) => isPrivateBot(row, { ...scope, teamId: row.teamId! }))
  // Do not pick among conflicting legacy appointments. The owner chooses in the sidebar.
  const distinct = new Set(legacy.map((bot) => bot.chiefIdentityId ?? bot.sessionId))
  const identity =
    distinct.size > 1
      ? undefined
      : legacy[0]
        ? identityOf(legacy[0])
        : { id, title: 'Bily', avatar: derivedAvatar(id) }
  const selection: ChiefSelection = {
    _id: scope.ownerId,
    chiefRevision: identity ? 1 : 0,
    ...(identity ? { identity } : {}),
    selectedAt: new Date(),
  }

  await chiefSelections().insertOne(selection, { session })

  return selection
}

export async function initialSettings(
  scope: Audience,
  selection: ChiefSelection,
  bot: AgentConversation | null,
  preferences: Preferences,
  session: ClientSession,
): Promise<OwnerSettings> {
  const rows = await agentTriggers()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.ownerId,
        dedupeKey: { $regex: `^${PROACTIVE_DEDUPE_PREFIX}` },
      },
      { session },
    )
    .toArray()
  const own = rows.find((row) => row.targetSessionId === bot?.sessionId && row.targetSessionId)
  const zone = own?.timeZone && isValidTimeZone(own.timeZone) ? own.timeZone : undefined
  const browser =
    preferences.timeZone && isValidTimeZone(preferences.timeZone) ? preferences.timeZone : undefined
  const timeZone = zone ?? browser ?? 'UTC'
  const activeHours = isActiveHours(own?.proactive?.activeHours)
    ? own.proactive.activeHours
    : DEFAULT_ACTIVE_HOURS
  const day = localClock(new Date(), timeZone).day

  return {
    ...scope,
    _id: ownerKey(scope),
    revision: 1,
    chiefRevision: selection.chiefRevision,
    status: 'needs_selection',
    deliveryVersion: rows.length ? 1 : 2,
    timeZone,
    zoneSource: zone ? 'legacy' : browser ? 'browser' : 'default',
    activeHours,
    locale: preferences.locale ?? bot?.metadata?.locale ?? 'en',
    budget: { day, spent: 0 },
    differingSchedules: rows.some(
      (row) =>
        (row.timeZone && row.timeZone !== timeZone) ||
        (row.proactive?.activeHours &&
          (row.proactive.activeHours.from !== activeHours.from ||
            row.proactive.activeHours.until !== activeHours.until)),
    ),
  }
}

export async function clearProjections(userId: string, session: ClientSession, teamId?: string) {
  const filter = { userId, ...(teamId ? { teamId } : {}) }

  await agentConversations().updateMany(
    { ...filter, isChiefOfStaff: true },
    {
      $unset: { isChiefOfStaff: '', chiefRevision: '' },
      $push: pushTimelineEvent({
        kind: 'bot_role_changed',
        actorId: userId,
        at: new Date(),
        isChiefOfStaff: false,
      }),
    },
    { session },
  )
  await agentConversations().updateMany(
    { ...filter, chiefDestination: true },
    { $unset: { chiefDestination: '' } },
    { session },
  )
}

/** A new local identity starts without grants. Promotion keeps the existing Bot's selections. */
export async function provisionChief(
  { ownerId: userId, teamId }: Audience,
  identity: NonNullable<ChiefSelection['identity']>,
  locale: string,
  botId: string,
  session: ClientSession,
) {
  const { createBot } = await import('./bots')
  const avatar = botAvatarSchema.safeParse(identity.avatar)

  await createBot(
    userId,
    teamId,
    false,
    {
      source: { via: 'new_bot' },
      onboarding: true,
      title: identity.title,
      avatar: avatar.success ? avatar.data : derivedAvatar(identity.id),
      locale,
    },
    botId,
    session,
  )

  return agentConversations().findOneAndUpdate(
    { sessionId: botId, teamId, userId },
    {
      $set: {
        credentialAccess: {
          ...emptyCredentialSelection(),
          personalCredentialIds: [],
          updatedAt: new Date(),
          updatedBy: userId,
        },
      },
    },
    { session, returnDocument: 'after' },
  )
}
