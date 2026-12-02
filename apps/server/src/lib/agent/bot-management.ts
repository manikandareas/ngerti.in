import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { agentConversations, getConversationBySessionId, getConversations } from './db'
import { credentialSource } from './db/credential-source'
import { pushTimelineEvent } from './db/participants'

import type { AgentConversation } from './db'
import type { ThreadActor } from './thread-bridge'

export function isActiveChief(
  bot: AgentConversation | null | undefined,
  actor: Pick<ThreadActor, 'userId' | 'teamId'>,
) {
  return Boolean(
    bot?.isChiefOfStaff === true &&
    bot.avatar &&
    !bot.kind &&
    !bot.archivedAt &&
    !bot.parentSessionId &&
    bot.userId === actor.userId &&
    bot.teamId === actor.teamId,
  )
}

export async function setChiefOfStaff(
  userId: string,
  teamId: string,
  botId: string,
  enabled: boolean,
) {
  const result = await agentConversations().updateOne(
    {
      sessionId: botId,
      userId,
      teamId,
      avatar: { $exists: true },
      kind: { $exists: false },
      parentSessionId: { $exists: false },
      ...(enabled ? { archivedAt: { $exists: false } } : {}),
    },
    {
      $set: { isChiefOfStaff: enabled },
      $push: pushTimelineEvent({
        kind: 'bot_role_changed',
        actorId: userId,
        at: new Date(),
        isChiefOfStaff: enabled,
      }),
    },
  )
  if (!result.matchedCount) throw new AppError(404, 'not_found', 'Bot not found')
  return { isChiefOfStaff: enabled }
}

export async function requireChief(actor: ThreadActor) {
  const bot = await getConversationBySessionId(actor.sessionId)
  if (!bot || !isActiveChief(bot, actor) || !(await getTeamMembership(actor.userId, actor.teamId)))
    throw new AppError(
      403,
      'chief_of_staff_required',
      'Chief of Staff is required for this operation.',
    )
  return bot
}

export async function ownedBot(actor: ThreadActor, botId: string, includeArchived = false) {
  const bot = await getConversationBySessionId(botId)
  if (
    !bot?.avatar ||
    bot.kind ||
    bot.parentSessionId ||
    bot.userId !== actor.userId ||
    bot.teamId !== actor.teamId ||
    (!includeArchived && bot.archivedAt)
  )
    throw new AppError(404, 'not_found', 'Bot not found')
  return bot
}

/** Ordinary Tasks keep their own tree controls. Managing another Bot's tree needs the live grant. */
export async function requirePeerManagement(
  actor: ThreadActor,
  source: AgentConversation,
  target: AgentConversation,
) {
  if (source.sessionId === target.sessionId) return
  const [sourceRoot, targetRoot] = await Promise.all([
    credentialSource(source),
    credentialSource(target),
  ])
  if (sourceRoot.sessionId === targetRoot.sessionId && !target.avatar) return
  const root =
    targetRoot.sessionId === target.sessionId
      ? target
      : await getConversationBySessionId(targetRoot.sessionId)
  if (root?.avatar) await requireChief(actor)
}

export async function updateManagedBot(
  actor: ThreadActor,
  botId: string,
  patch: {
    title?: string
    avatar?: string
    instructions?: string
  },
) {
  await requireChief(actor)
  const target = await ownedBot(actor, botId)
  if (botId === actor.sessionId) throw new Error('Use update_self for your own profile.')
  if (Object.keys(patch).length === 0) throw new Error('No profile changes provided.')
  const result = await agentConversations().updateOne(
    {
      sessionId: botId,
      userId: actor.userId,
      teamId: actor.teamId,
      avatar: { $exists: true },
      kind: { $exists: false },
      archivedAt: { $exists: false },
    },
    {
      $set: { ...patch, ...(patch.title !== undefined ? { titleManuallySet: true } : {}) },
      $push: pushTimelineEvent({
        kind: 'bot_managed',
        actorId: actor.userId,
        at: new Date(),
        sourceBotId: actor.sessionId,
        fields: Object.keys(patch),
      }),
    },
  )
  if (!result.matchedCount) throw new Error('Bot no longer available.')
  if (patch.avatar !== undefined && target._id)
    await (await import('@/lib/identity/avatar-upload')).pruneAvatars(target._id.toHexString())
  return { session_id: botId, updated: Object.keys(patch) }
}

export async function listManagedBots(actor: ThreadActor, cursor?: string) {
  await requireChief(actor)
  const page = await getConversations(actor.userId, {
    teamId: actor.teamId,
    scope: 'mine',
    bots: true,
    archived: 'exclude',
    limit: 30,
    cursor,
  })
  const bots = page.conversations.filter((bot) => !bot.parentSessionId)
  const [
    { getActiveAgentRunsForSessions },
    { botRuntimes, botPresence },
    { currentPick },
    { openInputRequests },
    { listPendingUserMessages },
  ] = await Promise.all([
    import('./run-store'),
    import('./bot-presence'),
    import('./thread-runtime'),
    import('./db/pending-decision'),
    import('./pending-queue'),
  ])
  const [runs, runtimes, queues] = await Promise.all([
    getActiveAgentRunsForSessions(bots),
    botRuntimes(actor.teamId, bots),
    Promise.all(bots.map((bot) => listPendingUserMessages(bot.userId, bot.sessionId))),
  ])
  return {
    bots: bots.map((bot, i) => ({
      session_id: bot.sessionId,
      name: bot.title,
      instructions: bot.instructions ?? '',
      isChiefOfStaff: bot.isChiefOfStaff === true,
      runtime_id: bot.runtimeId,
      runtime: bot.runtimeLabel,
      ...currentPick(bot),
      presence: botPresence({
        ownerRemoved: false,
        runtime: runtimes[i] ?? null,
        busy: Boolean(runs[i]),
      }),
      open_questions: openInputRequests(bot).length,
      queued_messages: queues[i]?.length ?? 0,
      last_active_at: bot.lastActiveAt,
    })),
    next_cursor: page.nextCursor,
  }
}

/** Canonical domain writes from conversation tokens have the same peer restriction as native tools. */
export async function requireScopedPeerManagement(
  actor: { userId: string; teamId?: string; sessionId?: string },
  target: AgentConversation,
) {
  if (!actor.sessionId || actor.sessionId === target.sessionId) return
  const rootLink = await credentialSource(target)
  const root =
    rootLink.sessionId === target.sessionId
      ? target
      : await getConversationBySessionId(rootLink.sessionId)
  if (!root?.avatar) return
  const source = await getConversationBySessionId(actor.sessionId)
  if (!actor.teamId || !source || source.userId !== actor.userId || source.teamId !== actor.teamId)
    throw new AppError(403, 'forbidden', 'The management source is not owned by this person.')
  await requirePeerManagement(
    { userId: actor.userId, teamId: actor.teamId, sessionId: actor.sessionId, locale: 'en' },
    source,
    target,
  )
}
