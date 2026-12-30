import { createHash } from 'node:crypto'

import { channelIdOf } from '@/lib/agent/channel-wake'
import { isPrivateDestination } from '@/lib/agent/chief-store'
import { CHANNEL_DECISION_SENDER } from '@/lib/agent/db/channel-notes'
import { postText } from '@/lib/agent/db/channels'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations, agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'

import type { PreviewChatTurnArgs } from './chat-preview-run'
import type { AgentConversation, ConversationPreviewContext } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

type Audience = Pick<
  ConversationPreviewContext,
  'activeChannelId' | 'sharedChannel' | 'briefingPostIds' | 'briefingRequests' | 'workPostIndices' | 'activeTaskReportId'
>

const unavailable = () => new AppError(409, 'chat_changed', 'This chat changed. Try again.')

/** The channel is assigned by admission, never by words or quoted text in the prompt. */
export async function botAudience(args: PreviewChatTurnArgs, bot: AgentConversation) {
  const ids = args.run.channelIds ?? []
  const id = args.groupRoutineChannelId ?? ids[0]

  if ((args.run.channelWoken && !id) || ids.some((value) => value !== id)) throw unavailable()
  if (!id) return { audience: {} as Audience }
  const channel = await agentConversations().findOne({
    sessionId: id,
    teamId: args.teamId,
    kind: 'channel',
    archivedAt: { $exists: false },
    agentSessionIds: bot.sessionId,
  })

  if (!channel) throw unavailable()
  const scope = { ownerId: args.userId, teamId: args.teamId }
  const privateChat = isPrivateDestination(channel, scope, bot.sessionId)

  if (channel.chiefPrivate && !privateChat) throw unavailable()
  const audience: Audience = {
    activeChannelId: id,
    ...(args.channelInput?.taskReportId ? { activeTaskReportId: args.channelInput.taskReportId } : {}),
    ...(args.channelInput?.workPostIndices ? { workPostIndices: args.channelInput.workPostIndices } : {}),
    ...(!privateChat ? { sharedChannel: true } : {}),
  }

  if (channel.chiefDestination && privateChat && args.channelInput) {
    const { ownerPostIds, answers = [] } = args.channelInput

    audience.briefingPostIds = [
      ...new Set([...ownerPostIds, ...answers.map((answer) => answer.postId)]),
    ]
    if (audience.briefingPostIds.length) {
      const { briefingContext } = await import('@/lib/agent/proactive-replies')
      const { requests, prompt } = await briefingContext(
        scope,
        bot.sessionId,
        id,
        ownerPostIds,
        answers,
      )

      audience.briefingRequests = requests

      return { audience, channel, briefing: prompt }
    }
  }

  return { audience, channel }
}

/**
 * Under the existing single-run claim, swap the active attachment before the runtime opens.
 * The registry checks that exact native id on every reuse. Never load an unscoped legacy
 * attachment into a new audience, even if this replica still has the old transport cached.
 */
export async function activateBotAudience(
  bot: AgentConversation,
  audience: Audience,
  turnKey: string,
) {
  const id = createHash('sha256')
    .update(
      JSON.stringify([
        bot.teamId,
        bot.sessionId,
        bot.runtimeId,
        audience.activeChannelId,
        Boolean(audience.sharedChannel),
      ]),
    )
    .digest('hex')

  if (bot.previewAudience === id) return
  const previous = liveAttachment(bot)
  const target = bot.inactiveBotSessions?.[id]
  const saved = await updateConversationSettings(
    {
      sessionId: bot.sessionId,
      teamId: bot.teamId,
      userId: bot.userId,
      'claudeCodePreviewContext.activeTurnKey': turnKey,
      settingsRevision: bot.settingsRevision ?? { $exists: false },
      previewAudience: bot.previewAudience ?? { $exists: false },
      'claudeCodePreview.openabSessionId': bot.claudeCodePreview?.openabSessionId ?? {
        $exists: false,
      },
    },
    {
      $set: {
        previewAudience: id,
        ...(previous && bot.previewAudience
          ? { [`inactiveBotSessions.${bot.previewAudience}`]: previous }
          : {}),
        ...(target ? { claudeCodePreview: target } : {}),
        ...(!target && previous ? { initialSessionConfig: storedPick(previous) } : {}),
      },
      $unset: {
        [`inactiveBotSessions.${id}`]: '',
        ...(!target ? { claudeCodePreview: '' as const } : {}),
      },
    },
    { actorId: 'system', via: 'session_start' },
  )

  if (!saved.matchedCount) throw unavailable()
}

/** Never use a Bot-wide compaction or mixed assistant output to reconstruct a channel. */
export async function channelHistory(
  channel: AgentConversation,
  before?: number,
): Promise<UIMessage[]> {
  if (before === undefined) return []
  const rows = await agentMessages()
    .find({
      sessionId: channel.sessionId,
      userId: channel.userId,
      index: { $lt: before },
      messageId: { $not: /^briefing-/ },
    })
    .sort({ index: -1 })
    .limit(40)
    .toArray()

  return rows.toReversed().flatMap((row): UIMessage[] => {
    const text = postText(row.parts)

    if (!text) return []
    // Quotes and tool payloads may refer to sources whose access changed after delivery.
    const meta = parseMessageMetadata(row.metadata)

    if (meta?.replyTo?.id?.startsWith('briefing-')) return []

    return [{ id: row.messageId, role: 'user', metadata: meta, parts: [{ type: 'text', text }] }]
  })
}

export function privateBotHistory(messages: UIMessage[]) {
  let inChannel = true

  return messages.filter((message) => {
    if (message.role === 'user') {
      const metadata = parseMessageMetadata(message.metadata)

      inChannel =
        metadata?.sender.id === CHANNEL_DECISION_SENDER ||
        Boolean(channelIdOf({ source: metadata?.source, metadata }))
    }

    return !inChannel
  })
}
