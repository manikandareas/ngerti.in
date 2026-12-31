import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { initializeSessionBypass } from './auto-mode/store'
import { derivedAvatar } from './bot-avatars'
import { BOT_DISCOVERY_INSTRUCTIONS } from './bot-starters'
import { botChange, upsertConversationShell } from './db'
import { ensureProactiveRoutine } from './proactive-setup'

import type { BotAvatar, BotAvatarBackground } from './bot-avatars'
import type { AgentConversation } from './db'
import type { BotChangeSource } from './db/timeline-events'

export type NewBot = {
  /** What is making it, for the record kept with its face. */
  source: BotChangeSource
  onboarding?: boolean
  managedOffer?: AgentConversation['managedOffer']
  instructions?: string
  botCreation?: { requestId: string; payloadHash: string }
  locale?: string
  title?: string
  avatar?: BotAvatar
  background?: BotAvatarBackground
  agentRuntime?: NonNullable<AgentConversation['agentRuntime']>
  providerConnectionId?: string
  runtimeId?: string
  runtimeLabel?: string
  /** IANA zone for the proactive check-in's active hours; UTC when absent. */
  timeZone?: string
}

const isDuplicateKey = (error: unknown) => (error as { code?: number }).code === 11000

/**
 * A Bot exists, with the name and face its maker chose, before anyone types:
 * "+" on Bots and the create_bot tool. `userId` owns it, so it is their 1:1 chat.
 * `bypass` is its permission mode: full access when a person chose it, the
 * caller's own mode when an agent made it.
 */
export async function createBot(
  userId: string,
  teamId: string,
  bypass: boolean,
  bot: NewBot,
  sessionId: string = randomUUID(),
  session?: import('mongodb').ClientSession,
) {
  const avatar = bot.avatar ?? derivedAvatar(sessionId)
  const title = bot.title ?? 'New Bot'
  const { source, agentRuntime, runtimeId, runtimeLabel } = bot
  const background = bot.background === 'none' ? undefined : bot.background
  const instructions = bot.instructions ?? (bot.onboarding ? BOT_DISCOVERY_INSTRUCTIONS : undefined)

  const { isNew } = await upsertConversationShell(
    {
      sessionId,
      userId,
      teamId,
      title,
      firstMessage: '',
      bot: {
        avatar,
        ...(background ? { background } : {}),
        change: botChange({ actorId: userId, ...source }, avatar),
      },
      ...(bot.botCreation ? { botCreation: bot.botCreation } : {}),
      ...(instructions !== undefined ? { instructions } : {}),
      ...(bot.managedOffer ? { managedOffer: bot.managedOffer } : {}),
      ...(bot.onboarding ? { botOnboarding: 'pending' as const } : {}),
      ...(bot.locale ? { locale: bot.locale } : {}),
      ...(bot.providerConnectionId ? { providerConnectionId: bot.providerConnectionId } : {}),
      ...(agentRuntime ? { agentRuntime } : {}),
      ...(runtimeId ? { runtimeId, ...(runtimeLabel ? { runtimeLabel } : {}) } : {}),
    },
    session,
  ).catch((error: unknown) => {
    // The same request, running at the same time, made the Bot first.
    if (bot.botCreation && !session && isDuplicateKey(error)) return { isNew: false }
    throw error
  })
  // Account setup initializes local scheduling only after its transaction commits.

  if (session) return { sessionId, title, avatar }
  const startBypass = () =>
    initializeSessionBypass(sessionId, userId, bypass).catch((error: unknown) => {
      // The same request, running at the same time, saved the mode first.
      if (!bot.botCreation || !isDuplicateKey(error)) throw error
    })

  if (bot.botCreation && !isNew) {
    const { getConversationBySessionId } = await import('./db')
    const current = await getConversationBySessionId(sessionId)

    if (
      !current ||
      current.userId !== userId ||
      current.teamId !== teamId ||
      !current.avatar ||
      current.botCreation?.payloadHash !== bot.botCreation.payloadHash
    )
      throw new AppError(
        409,
        'idempotency_conflict',
        'This requestId is already bound to a different Bot creation.',
      )
    await startBypass()

    return {
      sessionId,
      title: current.title,
      avatar: current.avatar,
      ...(current.avatarBackground ? { avatarBackground: current.avatarBackground } : {}),
    }
  }
  await startBypass()
  if (isNew) await ensureProactiveRoutine({ userId, teamId, sessionId, timeZone: bot.timeZone })

  return {
    sessionId,
    title,
    avatar,
    ...(background ? { avatarBackground: background } : {}),
  }
}
