import { db, withTransaction } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'

import { botAvatarSchema } from './bot-avatars'
import { isBotChat } from './db/archive'
import { agentConversations } from './db/shared'

import type { AgentConversation } from './db/shared'
import type { ActiveHours } from './proactive'
import type { ClientSession } from 'mongodb'

export type Audience = { ownerId: string; teamId: string }
export type ChiefSelection = {
  _id: string
  chiefRevision: number
  /** Only portable, public identity fields. No workspace grants or runtime configuration. */
  identity?: { id: string; title: string; avatar: string }
  selectedAt: Date
  lastDeliveryId?: string
  checkedAt?: Date
}
export type OwnerSettings = Audience & {
  _id: string
  revision: number
  chiefRevision: number
  chiefBotId?: string
  dmChannelId?: string
  status: 'ready' | 'setup' | 'needs_selection' | 'repair'
  deliveryVersion: 1 | 2
  timeZone: string
  zoneSource: 'legacy' | 'browser' | 'default' | 'owner'
  activeHours: ActiveHours
  locale: string
  differingSchedules?: boolean
  budget?: { day: string; spent: number; lastAt?: Date }
  briefingDay?: string
  briefingAt?: Date
  selectionNonce?: string
  normalReservation?: string
  briefingReservation?: string
  deliveryWarning?: boolean
  checkedAt?: Date
}
export const chiefSelections = () => db().collection<ChiefSelection>('agent_chief_selections')
export const proactiveOwners = () => db().collection<OwnerSettings>('agent_proactive_owners')
export const ownerKey = ({ teamId, ownerId }: Audience) => `${teamId}:${ownerId}`

export function isPrivateBot(
  bot: AgentConversation | null | undefined,
  scope: Audience,
): bot is AgentConversation {
  if (!bot?.avatar) return false

  return (
    !bot.kind &&
    !bot.parentSessionId &&
    !bot.archivedAt &&
    !bot.external &&
    bot.userId === scope.ownerId &&
    bot.teamId === scope.teamId &&
    bot.generalAccess === 'none' &&
    !bot.participantIds?.some((id) => id !== scope.ownerId)
  )
}

export function isPrivateDestination(
  dm: AgentConversation | null | undefined,
  scope: Audience,
  botId: string,
): dm is AgentConversation {
  if (!dm) return false

  return (
    isBotChat(dm) &&
    dm.agentSessionIds?.[0] === botId &&
    dm.sessionId !== botId &&
    dm.userId === scope.ownerId &&
    dm.teamId === scope.teamId &&
    !dm.external &&
    !dm.parentSessionId &&
    !dm.archivedAt &&
    dm.generalAccess === 'none' &&
    !dm.participantIds?.some((id) => id !== scope.ownerId)
  )
}

/** Always verify both sides of the binding. A role projection alone is not a grant. */
export async function liveChief(scope: Audience, session?: ClientSession) {
  const owner = await proactiveOwners().findOne({ _id: ownerKey(scope) }, { session })

  if (!owner?.chiefBotId || !owner.dmChannelId || owner.status === 'needs_selection') return null
  const selection = await chiefSelections().findOne(
    { _id: scope.ownerId, chiefRevision: owner.chiefRevision },
    { session },
  )

  if (!selection?.identity) return null
  const bot = await agentConversations().findOne({ sessionId: owner.chiefBotId }, { session })

  if (
    !isPrivateBot(bot, scope) ||
    !bot.chiefPrivate ||
    !bot.isChiefOfStaff ||
    bot.chiefIdentityId !== selection.identity.id ||
    bot.chiefRevision !== selection.chiefRevision
  )
    return null
  const dm = await agentConversations().findOne({ sessionId: owner.dmChannelId }, { session })

  if (!isPrivateDestination(dm, scope, bot.sessionId) || !dm.chiefPrivate || !dm.chiefDestination)
    return null

  return { owner, selection, bot, dm }
}

// A display name and a portable avatar are part of the account identity. Never copy a
// workspace's uploaded file URL, configuration or instructions to a different session.
export async function syncChiefProfile(userId: string, sessionId: string) {
  await withTransaction(async (session) => {
    const bot = await agentConversations().findOne(
      {
        userId,
        sessionId,
        isChiefOfStaff: true,
        chiefPrivate: true,
        archivedAt: { $exists: false },
      },
      { session },
    )

    if (
      !bot?.chiefIdentityId ||
      !bot.chiefRevision ||
      !bot.teamId ||
      !(await getTeamMembership(userId, bot.teamId, session))
    )
      return
    const avatar = botAvatarSchema.safeParse(bot.avatar)
    const active = { chiefRevision: bot.chiefRevision, chiefIdentityId: bot.chiefIdentityId }
    const change = await chiefSelections().updateOne(
      {
        _id: userId,
        chiefRevision: bot.chiefRevision,
        'identity.id': bot.chiefIdentityId,
      },
      {
        $set: {
          'identity.title': bot.title,
          ...(avatar.success ? { 'identity.avatar': avatar.data } : {}),
        },
      },
      { session },
    )

    if (change.matchedCount)
      await agentConversations().updateMany(
        {
          userId,
          sessionId: { $ne: sessionId },
          isChiefOfStaff: true,
          chiefPrivate: true,
          ...active,
        },
        { $set: { title: bot.title, ...(avatar.success ? { avatar: avatar.data } : {}) } },
        { session },
      )
  })
}

export async function hasChiefRole(
  bot: AgentConversation | null | undefined,
  actor: { userId: string; teamId: string },
) {
  if (
    !bot?.isChiefOfStaff ||
    !bot.chiefPrivate ||
    bot.userId !== actor.userId ||
    bot.teamId !== actor.teamId ||
    !(await getTeamMembership(actor.userId, actor.teamId))
  )
    return false

  return (
    (await liveChief({ ownerId: actor.userId, teamId: actor.teamId }))?.bot.sessionId ===
    bot.sessionId
  )
}
