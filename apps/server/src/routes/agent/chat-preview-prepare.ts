import { agentMessages } from '@/lib/agent/db/shared'
import { portableForkMessages } from '@/lib/agent/projects/forks'
import { wakeAfterTurn } from '@/lib/agent/channel-chat'
import {
  clearConversationPreviewTurn,
  getConversationBySessionId,
  openConversationPromptSuggestion,
} from '@/lib/agent/db'
import { turnLanguage } from '@/lib/agent/db/ancestor-user-texts'
import { isBot } from '@/lib/agent/db/read-state'
import { renderInjectedUserMessages } from '@/lib/agent/pending-messages'
import { takeTurnQueue } from '@/lib/agent/pending-queue'
import { markCarried } from '@/lib/agent/retract-marks'
import { ngertiinToolsVersion } from '@/lib/claude-code-preview/ngertiin-tools-mcp'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { buildPreviewSystemPrompt, withPageContext } from '@/lib/claude-code-preview/preview-prompt'
import { previewCompactionSummary } from '@/lib/claude-code-preview/preview-transcript'
import { runtimeAttachments } from '@/lib/claude-code-preview/runtime-attachments'
import {
  activateBotAudience,
  botAudience,
  channelHistory,
  privateBotHistory,
} from './bot-turn-context'
import { resolvePreviewTurnMemory } from './chat-preview-memory'
import { traceAgentChatError } from './trace'
import { getUserMessageTexts } from './transcript'
import { turnInputMessages } from './turn-start-frame'
import type { PreviewTurnMemory } from './chat-preview-memory'
import type { PreviewChatTurnArgs } from './chat-preview-turn'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { PreviewSessionAccessOptions } from '@/lib/claude-code-preview/credentials-mcp'
import type { RuntimeAttachment } from '@/lib/claude-code-preview/runtime-attachments'
import type { UIMessage } from 'ai'

import { persistPreviewTurnContext } from './chat-preview-context'
import { turnPromptMessages, turnPrompt, resumeMessage } from './chat-preview-prompt'

export type PreparedPreviewTurn = {
  workspaceBound?: boolean
  memory: PreviewTurnMemory | null
  systemPrompt: string | undefined
  /** This turn's options for `previewSessionAccess`. */
  accessOptions: PreviewSessionAccessOptions
  /** Everything but the user's own words, prompted ahead of them. */
  message: string
  /** The user's own words, prompted last so a leading slash command reaches the agent. */
  text: string
  attachments: RuntimeAttachment[]
  freshSessionMessage: (uncertain?: boolean) => string
  /** Queued-while-idle messages folded into the first prompt; persisted too. */
  carried: PendingUserMessage[]
  clearActiveTurn: () => Promise<void>
  openPromptSuggestion: () => Promise<void>
}

export async function preparePreviewTurn(
  args: PreviewChatTurnArgs,
  requestId: string,
): Promise<PreparedPreviewTurn> {
  const { sessionId, userId, teamId } = args
  const actorUserId = args.actorUserId ?? userId
  const conversation = await getConversationBySessionId(sessionId)
  const bot = conversation && isBot(conversation) ? conversation : null
  const { audience, channel, briefing } = bot
    ? await botAudience(args, bot)
    : { audience: {}, channel: undefined, briefing: undefined }

  await persistPreviewTurnContext(args, requestId, audience, conversation)
  if (bot) await activateBotAudience(bot, audience, requestId)

  const promptMessages = turnPromptMessages(args.messages, args.resume)
  const messages = channel
    ? [
        ...(await channelHistory(channel, args.channelInput?.firstPostIndex)),
        ...(args.resume ? [] : promptMessages.slice(-(args.channelInput?.count ?? 1))),
      ]
    : bot
      ? privateBotHistory(promptMessages)
      : promptMessages
  const userTexts = getUserMessageTexts(messages)
  const [memory, systemPrompt, compactionSummary, drained, toolsVersion, language] =
    await Promise.all([
      args.run.proactive || channel
        ? null
        : resolvePreviewTurnMemory({
            sessionId,
            userId: actorUserId,
            teamId,
            requestId,
          }).catch((err: unknown): PreviewTurnMemory | null => {
            traceAgentChatError('agent.chat.preview_memory.error', err, args.run.trace, {})

            return null
          }),
      buildPreviewSystemPrompt({
        activeChannelId: audience.activeChannelId,
        sharedChannel: audience.sharedChannel,
        provider: args.endpoint.provider,
        runtimeId: args.endpoint.runtimeId,
        userId: actorUserId,
        conversationOwnerUserId: userId,
        teamId,
        sessionId,
        locale: args.locale,
        ...(args.slackThread ? { slackThread: args.slackThread } : {}),
      }).catch((err: unknown): string | undefined => {
        traceAgentChatError('agent.chat.preview_prompt.error', err, args.run.trace, {})

        return undefined
      }),
      bot ? null : previewCompactionSummary(sessionId, userId),
      args.run.proactive || channel
        ? []
        : takeTurnQueue(userId, sessionId, actorUserId, args.channelTurn).then(
            markCarried(requestId),
          ),
      ngertiinToolsVersion({
        turn: { key: requestId, streamId: args.run.streamId },
        userId: actorUserId,
        conversationOwnerUserId: userId,
        teamId,
        sessionId,
      }),
      turnLanguage(sessionId, userTexts, args.locale),
    ])
  // A channel that syncs its thread into the transcript may already hold a queued message.
  const carried = drained.filter((entry) => !args.messages.some((m) => m.id === entry.id))

  const inputs = channel
    ? args.resume
      ? []
      : messages.slice(-(args.channelInput?.count ?? 1))
    : turnInputMessages(messages)
  // A rewind retains the old transcript for people. Rebuild the model's
  // portable context from the authoritative active rows, even on a stale client.
  const activeHistory = conversation?.projectHistory
    ? await portableForkMessages(
        agentMessages()
          .find({
            sessionId,
            userId,
            excludedFromContext: { $ne: true },
            messageId: { $nin: inputs.map((message) => message.id) },
          })
          .sort({ index: -1 })
          .limit(501)
          .batchSize(10),
      )
    : undefined
  const attachments = args.resume
    ? []
    : await runtimeAttachments(
        inputs.flatMap((m) => m.parts),
        { teamId, userId: actorUserId, sessionId },
      )

  const { lead, text } = turnPrompt({
    resume: resumeMessage(args.resume),
    inputs,
    turnContext: await withPageContext([args.turnContext, briefing].filter(Boolean).join('\n\n'), {
      ...args,
      provider: args.endpoint.provider,
    }),
    carried: carried.length > 0 ? renderInjectedUserMessages(carried) : '',
    language,
  })

  return {
    workspaceBound: Boolean(conversation?.workspace?.computer),
    memory,
    attachments,
    systemPrompt,
    accessOptions: {
      turn: { key: requestId, streamId: args.run.streamId },
      humanTurn: args.humanTurn,
      toolsVersion,
      parentSessionId: conversation?.parentSessionId,
      bot: isBot(conversation),
      ...(args.endpoint.provider === 'pi' &&
        conversation?.delegation?.flow && conversation.parentSessionId &&
        !conversation.workspace && !bot && !args.run.proactive && actorUserId === userId &&
        { botWork: true }),
      ...(args.endpoint.provider === 'pi' &&
        bot &&
        channel &&
        actorUserId === userId &&
        !audience.sharedChannel &&
        !channel.chiefDestination &&
        !bot.chiefPrivate &&
        !bot.isChiefOfStaff &&
        !args.run.proactive &&
        !args.groupRoutineChannelId && { botDm: channel.sessionId }),
    },
    message: lead(),
    text,
    freshSessionMessage: (uncertain?: boolean) =>
      lead(
        previewHistoryPreamble(
          activeHistory ? [...activeHistory.messages, ...(args.resume ? [] : inputs)] : messages,
          activeHistory ? null : compactionSummary,
          uncertain,
          args.resume ? 0 : inputs.length,
        ),
      ),
    carried,
    clearActiveTurn: async () => {
      await clearConversationPreviewTurn(sessionId, teamId, requestId).catch((err: unknown) => {
        traceAgentChatError('agent.chat.preview_active_turn_clear.error', err, args.run.trace, {})
      })
      // What it posted in channels this turn wakes their other agents now, once.
      await wakeAfterTurn(sessionId).catch((err: unknown) => {
        traceAgentChatError('agent.channel.wake_after_turn.error', err, args.run.trace, {})
      })
    },
    openPromptSuggestion: () =>
      openConversationPromptSuggestion(sessionId, teamId, requestId).catch((err: unknown) => {
        traceAgentChatError('agent.chat.prompt_suggestion_open.error', err, args.run.trace, {})
      }),
  }
}

/** The carried queue as transcript messages (empty when nothing was queued). */
export function carriedUserMessages(carried: PendingUserMessage[]): UIMessage[] {
  return carried.map((entry) => ({
    id: entry.id,
    role: 'user',
    metadata: entry.metadata,
    parts: [{ type: 'text', text: entry.renderedText }],
  }))
}

export {
  lastUserMessageText,
  turnPromptMessages,
  turnPrompt,
  resumeMessage,
} from './chat-preview-prompt'
export { persistPreviewTurnContext } from './chat-preview-context'
