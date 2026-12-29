import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { startConversationTurn } from './conversation-turn'
import { getConversationBySessionId } from './db'
import { agentConversations } from './db/shared'
import { noteReplyFailed } from './reply-failed'

/** A person opens the newly created Bot's own chat, once. Never wakes an existing Bot. */
export async function startBotOnboarding(
  userId: string,
  teamId: string,
  botId: string,
  channelId: string,
  expectedChiefRevision?: number,
) {
  const [bot, channel] = await Promise.all([
    getConversationBySessionId(botId),
    getConversationBySessionId(channelId),
  ])

  if (
    !bot ||
    bot.userId !== userId ||
    bot.teamId !== teamId ||
    !bot.avatar ||
    bot.kind === 'channel' ||
    bot.archivedAt ||
    !channel ||
    channel.userId !== userId ||
    channel.teamId !== teamId ||
    channel.kind !== 'channel' ||
    channel.archivedAt ||
    channel.agentSessionIds?.length !== 1 ||
    channel.agentSessionIds[0] !== botId ||
    channel.generalAccess !== 'none' ||
    channel.group ||
    channel.external ||
    (bot.isChiefOfStaff &&
      (!bot.runtimeId ||
        !channel.chiefDestination ||
        bot.chiefRevision !== expectedChiefRevision)) ||
    channel.participantIds?.some((id) => id !== userId)
  ) {
    throw new AppError(404, 'not_found', 'New Bot chat not found')
  }
  const claimed = await agentConversations().updateOne(
    {
      sessionId: botId,
      userId,
      teamId,
      botOnboarding: 'pending',
      archivedAt: { $exists: false },
      ...(expectedChiefRevision
        ? { chiefRevision: expectedChiefRevision, isChiefOfStaff: true }
        : { isChiefOfStaff: { $ne: true } }),
    },
    { $set: { botOnboarding: 'active' } },
  )

  if (!claimed.modifiedCount) return { started: false }
  const locale = bot.metadata?.locale ?? 'en'

  try {
    const { run } = await startConversationTurn(
      {
        userId,
        teamId,
        targetSessionId: botId,
        introductionChannelId: channelId,
        messageId: `bot-onboarding:${botId}`,
        ...(bot.providerConnectionId ? { providerConnectionId: bot.providerConnectionId } : {}),
        locale,
      },
      bot,
      `The person just opened your private Bot chat (channelId ${channelId}). ` +
        `Use the language of their UI locale ${JSON.stringify(locale)} for the greeting. ` +
        'Send exactly one short, text-only channel_post to this channel using only label, channelId and text. Introduce yourself and give one example of a task they can send right away. ' +
        'End the turn immediately. Do not ask setup questions, create decision cards, inspect data or use other tools. This is a one-time introduction.',
      'agent.resource',
      {
        version: 1,
        sender: { type: 'system', id: 'ngertiin:bot-onboarding', displayName: 'Ngertiin' },
        source: 'agent.resource',
        resourceUrl: `/teams/${teamId}/agent/${channelId}`,
        sentAt: new Date().toISOString(),
      },
    )

    void run.catch(async (error: unknown) => {
      logError('agent.bot_onboarding.turn_failed', error)
      await noteReplyFailed(channelId, botId, error).catch((noticeError: unknown) => {
        logError('agent.bot_onboarding.notice_failed', noticeError)
      })
    })

    return { started: true }
  } catch (error) {
    // A rejected hand-off can be retried without creating another Bot or intro.
    await agentConversations().updateOne(
      { sessionId: botId, userId, teamId, botOnboarding: 'active' },
      { $set: { botOnboarding: 'pending' } },
    )
    throw error
  }
}
