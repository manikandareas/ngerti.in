import { randomUUID } from 'node:crypto'

import { isValidTimeZone } from '@/lib/cron'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { logError } from '@/lib/observability'

import { botAvatarSchema, derivedAvatar } from './bot-avatars'
import {
  clearProjections,
  identityOf,
  initialSelection,
  initialSettings,
} from './chief-initialization'
import {
  chiefSelections,
  isPrivateBot,
  isPrivateDestination,
  liveChief,
  ownerKey,
  proactiveOwners,
} from './chief-store'
import { upsertConversationShell } from './db/conversations'
import { pushTimelineEvent } from './db/participants'
import { agentConversations } from './db/shared'

import type { Preferences } from './chief-initialization'
import type { Audience } from './chief-store'
import type { AgentConversation } from './db/shared'

type Replacement = { botId: string; expectedChiefRevision: number }
const conflict = () =>
  new AppError(409, 'chief_changed', 'The Chief of Staff changed. Refresh and try again.')

async function bind(scope: Audience, preferences: Preferences, replacement?: Replacement) {
  const { ownerId: userId, teamId } = scope
  let canSchedule = false
  // Reserve once outside the retryable transaction. The shells and binding become visible together.
  const [botId, dmId, identityId] = [randomUUID(), randomUUID(), randomUUID()]
  const { createBot } = await import('./bots')
  let provisioned = false

  await withTransaction(async (session) => {
    provisioned = false
    const member = await getTeamMembership(userId, teamId, session)

    if (!member) throw new AppError(403, 'forbidden', 'Workspace membership is required.')
    canSchedule = member.role !== 'VIEWER'
    let selection = await chiefSelections().findOne({ _id: userId }, { session })
    const initial = !selection

    if (!selection) selection = await initialSelection(scope, session, identityId)
    let bot: AgentConversation | null = null

    if (replacement) {
      if (selection.chiefRevision !== replacement.expectedChiefRevision) throw conflict()
      bot = await agentConversations().findOne(
        { sessionId: replacement.botId, userId, teamId },
        { session },
      )
      if (!isPrivateBot(bot, scope))
        throw new AppError(409, 'private_bot_required', 'Select an active, private Bot you own.')
      if (
        selection.identity?.id === identityOf(bot).id &&
        (await liveChief(scope, session))?.bot.sessionId === bot.sessionId
      )
        return
      selection = {
        _id: userId,
        identity: identityOf(bot),
        chiefRevision: selection.chiefRevision + 1,
        selectedAt: new Date(),
      }
    }
    const fenced = await chiefSelections().replaceOne(
      { _id: userId, chiefRevision: replacement?.expectedChiefRevision ?? selection.chiefRevision },
      { ...selection, checkedAt: new Date() },
      { session },
    )

    if (!fenced.matchedCount) throw conflict()
    const existing = await proactiveOwners().findOne({ _id: ownerKey(scope) }, { session })

    if (!replacement && !initial && existing && (await liveChief(scope, session))) return
    const { identity, chiefRevision } = selection

    if (!bot && identity) {
      bot = await agentConversations().findOne(
        {
          userId,
          teamId,
          archivedAt: { $exists: false },
          $or: [{ sessionId: identity.id }, { chiefIdentityId: identity.id }],
        },
        { session, sort: { createdAt: 1, sessionId: 1 } },
      )
      if (!isPrivateBot(bot, scope)) bot = null
    }
    const revisitingLegacy =
      existing?.status === 'needs_selection' &&
      existing.deliveryVersion === 1 &&
      existing.zoneSource !== 'owner' &&
      Boolean(identity)
    const settings =
      !existing || revisitingLegacy
        ? await initialSettings(
            scope,
            selection,
            bot,
            existing ? { ...existing, ...preferences } : preferences,
            session,
          )
        : existing

    if (revisitingLegacy) settings.revision = existing.revision + 1
    if (identity) {
      await clearProjections(userId, session, initial || replacement ? undefined : teamId)
      if (!bot) {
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
            locale: settings.locale,
          },
          botId,
          session,
        )
        bot = await agentConversations().findOne({ sessionId: botId }, { session })
        provisioned = true
      }
      if (!isPrivateBot(bot, scope)) throw conflict()
      const chats = await agentConversations()
        .find(
          {
            userId,
            teamId,
            kind: 'channel',
            agentSessionIds: bot.sessionId,
            archivedAt: { $exists: false },
          },
          { session },
        )
        .sort({ chiefPrivate: -1, createdAt: 1, sessionId: 1 })
        .toArray()
      const dm = chats.find((chat) => isPrivateDestination(chat, scope, bot!.sessionId))

      if (!dm)
        await upsertConversationShell(
          {
            sessionId: dmId,
            userId,
            teamId,
            kind: 'channel',
            title: bot.title,
            firstMessage: '',
            privateChiefChatFor: bot.sessionId,
          },
          session,
        )
      const dmChannelId = dm?.sessionId ?? dmId

      await agentConversations().updateOne(
        { sessionId: dmChannelId, userId, teamId },
        {
          $set: { chiefPrivate: true, chiefDestination: true, watcherIds: [userId] },
        },
        { session },
      )
      await agentConversations().updateOne(
        { sessionId: bot.sessionId, userId, teamId },
        {
          $set: {
            isChiefOfStaff: true,
            chiefPrivate: true,
            chiefIdentityId: identity.id,
            chiefRevision,
            watcherIds: [userId],
          },
          $push: pushTimelineEvent({
            kind: 'bot_role_changed',
            actorId: userId,
            at: new Date(),
            isChiefOfStaff: true,
          }),
        },
        { session },
      )
      settings.chiefRevision = chiefRevision
      settings.chiefBotId = bot.sessionId
      settings.dmChannelId = dmChannelId
      settings.status = bot.botOnboarding === 'pending' ? 'setup' : 'ready'
    }
    await proactiveOwners().replaceOne({ _id: settings._id }, settings, { session, upsert: true })
  })
  if (provisioned && canSchedule) {
    const { ensureProactiveRoutine } = await import('./proactive-routine')
    const settings = await proactiveOwners().findOne({ _id: ownerKey(scope) })

    if (settings?.chiefBotId === botId)
      await ensureProactiveRoutine({
        userId,
        teamId,
        sessionId: botId,
        timeZone: settings.timeZone,
      })
  }
}

export async function ensureChief(scope: Audience, preferences: Preferences = {}) {
  if (!(await getTeamMembership(scope.ownerId, scope.teamId)))
    throw new AppError(403, 'forbidden', 'Workspace membership is required.')
  const current = await liveChief(scope)
  const existing = current?.owner ?? (await proactiveOwners().findOne({ _id: ownerKey(scope) }))

  if (
    !current &&
    (!existing ||
      existing.status !== 'needs_selection' ||
      (await chiefSelections().findOne({
        _id: scope.ownerId,
        chiefRevision: { $gt: existing.chiefRevision },
      })))
  ) {
    try {
      await bind(scope, preferences)
    } catch (error) {
      // A concurrent first entry can win the unique account insert before this snapshot saw it.
      if ((error as { code?: number }).code !== 11000) throw error
      await bind(scope, preferences)
    }
  }
  if (
    existing?.zoneSource === 'default' &&
    preferences.timeZone &&
    isValidTimeZone(preferences.timeZone)
  ) {
    const { setOwnerSchedule } = await import('./proactive-settings')

    await setOwnerSchedule(
      scope,
      { timeZone: preferences.timeZone, expectedRevision: existing.revision },
      'browser',
    )
  }
  if (preferences.locale && preferences.locale !== existing?.locale)
    await proactiveOwners().updateOne(
      { _id: ownerKey(scope) },
      { $set: { locale: preferences.locale } },
    )
  let owner = await proactiveOwners().findOne({ _id: ownerKey(scope) })

  if (owner?.deliveryVersion === 1) {
    const { migrateProactiveOwner } = await import('./proactive-migration')

    await migrateProactiveOwner(scope)
    owner = await proactiveOwners().findOne({ _id: ownerKey(scope) })
  }
  if (!owner) throw conflict()

  return owner
}

export async function setupJoinedOwner(ownerId: string, teamId: string) {
  try {
    await ensureChief({ ownerId, teamId })
  } catch (error) {
    // Membership remains usable. First entry retries incomplete setup.
    logError('agent.chief.setup_failed', error, { team_id: teamId })
  }
}

export async function setChiefOfStaff(
  userId: string,
  teamId: string,
  botId: string,
  expectedChiefRevision: number,
) {
  const scope = { ownerId: userId, teamId }

  await bind(scope, {}, { botId, expectedChiefRevision })
  // Rebind only previously initialized workspaces. Admission and delivery independently
  // repair a missed refresh, and a stale revision can never authorize the old session.
  const existing = await proactiveOwners()
    .find({ ownerId: userId, teamId: { $ne: teamId } }, { projection: { teamId: 1 } })
    .toArray()

  for (const local of existing) await setupJoinedOwner(userId, local.teamId)
  const { proactiveView } = await import('./proactive-settings')

  return proactiveView(scope)
}
