// Pre-prompt assembly for a Claude Code runtime turn: memory provider, the
// composed system prompt, the history preamble for a fresh inner session, and
// any messages queued while no turn was running (they ride the first prompt).

import { deliveredWorkId } from '@/lib/agent/work-prompts'
import { agentMessages } from '@/lib/agent/db/shared'
import { portableForkMessages } from '@/lib/agent/projects/forks'
import { wakeAfterTurn } from '@/lib/agent/channel-chat'
import {
  clearConversationPreviewLocalTools,
  clearConversationPreviewTurn,
  getConversationBySessionId,
  openConversationPromptSuggestion,
  setConversationPreviewContext,
} from '@/lib/agent/db'
import { turnLanguage } from '@/lib/agent/db/ancestor-user-texts'
import { isBot } from '@/lib/agent/db/read-state'
import {
  attributionHeader,
  parseMessageMetadata,
  renderAttributedMessage,
} from '@/lib/agent/message-metadata'
import { renderInjectedUserMessages } from '@/lib/agent/pending-messages'
import { takeTurnQueue } from '@/lib/agent/pending-queue'
import { answerHumanTurn } from '@/lib/agent/plan-decision'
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
import { responseLanguageLine } from './chat-system-messages'
import { traceAgentChatError } from './trace'
import { getUserMessageTexts } from './transcript'
import { turnInputMessages } from './turn-start-frame'

import type { PreviewTurnMemory } from './chat-preview-memory'
import type { PreviewChatTurnArgs } from './chat-preview-turn'
import type { AgentChatBody } from './types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { PreviewSessionAccessOptions } from '@/lib/claude-code-preview/credentials-mcp'
import type { RuntimeAttachment } from '@/lib/claude-code-preview/runtime-attachments'
import type { UIMessage } from 'ai'

type ResumeReason = NonNullable<AgentChatBody['resumeReason']>

function userText(message: UIMessage): string {
  return message.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && Boolean(p.text))
    .map((p) => p.text)
    .join('\n\n')
}

export function lastUserMessageText(messages: UIMessage[]): string {
  const message = messages.findLast((m) => m.role === 'user')

  return message ? renderAttributedMessage(message.id, userText(message), message.metadata) : ''
}

/**
 * The history a turn prompts from. A new turn answers the newest user message;
 * a retry of a failed turn ends on that attempt's stored reply, which must not
 * hide the message being retried.
 */
export function turnPromptMessages(
  messages: UIMessage[],
  resume: PreviewChatTurnArgs['resume'],
): UIMessage[] {
  if (resume) return messages

  return messages.slice(0, messages.findLastIndex((m) => m.role === 'user') + 1)
}

/**
 * Splits a turn into the user's own words, prompted last where the agent reads
 * a slash command, and everything Ngertiin adds ahead of them. The current
 * message's header ends that lead, so only attachment links separate it from
 * its words. A resume replaces the turn's messages, as it is not a new request.
 */
export function turnPrompt(args: {
  resume: string | null
  inputs: UIMessage[]
  turnContext?: string
  carried: string
  /** The user's language, named on every turn: a running agent reads its system prompt only once. */
  language?: string
}): { lead: (history?: string | null) => string; text: string } {
  const final = args.resume === null ? args.inputs.at(-1) : undefined
  // Only a verified sender's words take the last block; an unattested message
  // stays fenced in the lead even when nothing was said after it.
  const last = parseMessageMetadata(final?.metadata)?.unattested ? undefined : final
  const turn =
    args.resume === null
      ? [
          args.turnContext,
          ...(last ? args.inputs.slice(0, -1) : args.inputs).map((m) => lastUserMessageText([m])),
        ]
      : []
  const header = last ? attributionHeader(last.id, last.metadata) : ''

  return {
    lead: (history) =>
      [history, ...turn, args.carried, args.language && responseLanguageLine(args.language), header]
        .filter(Boolean)
        .join('\n\n'),
    text: args.resume ?? (last ? userText(last) : ''),
  }
}

const RESUME_MESSAGE: Record<ResumeReason, string> = {
  'permission-decision':
    'The permission proposal you were waiting on has been decided in Ngertiin. Read the ' +
    'decision from the proposal and carry on with the original task from there.',
  'approval-decision':
    'The command authorization you were waiting on has been decided in Ngertiin. Carry ' +
    'on with the original task from that outcome.',
  'client-tool':
    'Ngertiin Desktop has reported the local tool result. Carry on with the original task ' +
    'from there.',
}

const RESUME_FALLBACK =
  'Carry on with the task you were working on, from where the previous turn stopped.'

/**
 * A resume is not a new request: replaying the user's last message would make
 * the runtime redo work it has already done in this same native session.
 */
export function resumeMessage(resume: PreviewChatTurnArgs['resume']): string | null {
  if (!resume) return null

  return (resume.reason ? RESUME_MESSAGE[resume.reason] : undefined) ?? RESUME_FALLBACK
}

/**
 * The per-turn context which MCP handlers read back. A Group Routine's channel
 * scope and a client losing its local tool capability must be durable.
 */
export async function persistPreviewTurnContext(
  args: PreviewChatTurnArgs,
  requestId: string,
  audience: Awaited<ReturnType<typeof botAudience>>['audience'] = {},
): Promise<void> {
  if (args.humanTurn) await answerHumanTurn(args)
  const lastUser = args.messages.findLast((message) => message.role === 'user')
  const workPrompt =
    !args.resume &&
    lastUser &&
    deliveredWorkId(lastUser.id, parseMessageMetadata(lastUser.metadata)?.source)
  // A review wake has its own binding. It never acts as a human request or
  // grants authority to change goals, credentials or other Bot settings.
  const review =
    !args.resume &&
    args.origin === 'trigger' &&
    lastUser?.id.startsWith('work-review-') &&
    parseMessageMetadata(lastUser.metadata)?.sender.id === 'ngertiin:work-review'
      ? lastUser.id
      : undefined
  const onboarding =
    args.origin === 'trigger' && lastUser?.id === 'bot-onboarding:' + args.sessionId
  const source =
    (onboarding ||
      args.humanTurn ||
      args.goalContinuation ||
      args.run.channelWoken ||
      args.run.proactive) &&
    !args.resume
      ? args.run.proactive
        ? (args.run.proactiveSourceStreamId ?? args.run.streamId)
        : lastUser?.id
      : undefined

  try {
    await setConversationPreviewContext(args.sessionId, args.teamId, {
      ...audience,
      activeTurnKey: requestId,
      activeTurnStreamId: args.run.streamId,
      activeTurnKind: args.run.proactive ? 'proactive' : 'ordinary',
      ...(args.run.proactive
        ? { proactiveSourceStreamId: args.run.proactiveSourceStreamId ?? args.run.streamId }
        : {}),
      ...(workPrompt ? { activeWorkPromptId: workPrompt } : {}),
      ...(review ? { activeReviewWakeId: review } : {}),
      ...(source ? { activeTurnMessageId: source } : {}),
      activeTurnOrigin: args.origin,
      ...(args.groupRoutineChannelId ? { groupRoutineChannelId: args.groupRoutineChannelId } : {}),
      ...(args.localToolsEnabled ? { localTools: true } : {}),
      ...(args.secretCardEnabled ? { secretCard: true } : {}),
      ...(args.diagramId ? { diagramId: args.diagramId } : {}),
      ...(args.kubeContext ? { kubeContext: args.kubeContext } : {}),
    })

    return
  } catch (err: unknown) {
    traceAgentChatError('agent.chat.preview_context.error', err, args.run.trace, {})
    if (args.groupRoutineChannelId || args.run.proactive || audience.activeChannelId) throw err
  }
  // A stale `true` left by an earlier turn is this turn's own answer anyway.
  if (args.localToolsEnabled) return
  // This client runs no local tools, so it must not inherit an earlier Desktop
  // turn's capability. If the revoke cannot land either, the turn stops rather
  // than run with a capability nothing can substantiate.
  await clearConversationPreviewLocalTools(args.sessionId, args.teamId)
}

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

  await persistPreviewTurnContext(args, requestId, audience)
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
