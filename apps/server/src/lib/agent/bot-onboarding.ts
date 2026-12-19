import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { postChannelMessage } from './channel-chat'
import { createMessageMetadata } from './message-attribution'
import { noteReplyFailed } from './reply-failed'
import { startConversationTurn } from './conversation-turn'
import { getConversationBySessionId } from './db'
import { agentConversations } from './db/shared'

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
  const greet = expectedChiefRevision !== undefined && bot.firstBotGreeting

  try {
    if (greet) {
      await postChannelMessage(
        channel,
        {
          id: `first-chat:${botId}`,
          text: `Hi ${bot.title}! Help me set up my workspace and get started.`,
          metadata: await createMessageMetadata(userId, 'ngertiin'),
        },
        undefined,
        'introduction',
      )
    }
    const { run } = await startConversationTurn(
      {
        userId,
        teamId,
        targetSessionId: botId,
        introductionChannelId: channelId,
        messageId: `bot-onboarding:${botId}`,
        ...(bot.providerConnectionId ? { providerConnectionId: bot.providerConnectionId } : {}),
        locale: bot.metadata?.locale ?? 'en',
      },
      bot,
      (greet
        ? 'The person asks for help setting up their workspace and getting started. Reply to that request. '
        : '') +
        `The person just created you and opened your private Bot chat (channelId ${channelId}). ` +
        'Your first action is one short text-only channel_post to this channel in the person’s language, using only label, channelId and text. Do not look up other Bots or inspect workspace data for an introduction. ' +
        'Briefly introduce what you can help with, then ask one focused question to learn their goal. ' +
        'If your instructions establish coordination work, post only a short introduction to the chat, then call request_user_decision with category preference, one focused question about the work they want you to coordinate, and a one-sentence body saying why you ask. ' +
        'Use only label, category, question, body and options. Generate 2–4 concise, relevant choices as strings in options. The card also accepts a free-text answer. Do not replace the interactive card with a prose list or call any other tools on this turn. ' +
        'Wait for the answer and end this turn after creating the card. Follow-up turns should acknowledge the answer in the original chat, save confirmed responsibilities through update_self, and ask the next necessary scope question through the same card mechanism. ' +
        'Do not ask them to write a prompt or repeat setup. Do not start executing unrelated work. ' +
        'Save responsibilities and preferences with update_self as the conversation establishes them. This is a one-time introduction.',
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
