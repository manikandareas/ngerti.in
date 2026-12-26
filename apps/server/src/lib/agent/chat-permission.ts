import { isDeepStrictEqual } from 'node:util'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { post, read } from '@/lib/claude-code-preview/preview-tools/channel-inputs'
import { getTeamMembership } from '@/lib/identity'

import { isPrivateDestination, liveChief } from './chief-store'
import { getConversationBySessionId } from './db'
import { pushTimelineEvent } from './db/participants'
import { agentConversations } from './db/shared'
import { userDecisionInput } from './tools-skilled/decision-tools'

import type { Audience } from './chief-store'
import type { UnapprovedPermission } from './db/timeline-events'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/acp-permissions'

type ChatTurn = Audience & {
  sessionId: string
  requestId: string
  channelId?: string
  introduction: boolean
}

type ChatCall = {
  mcpToolName?: string
  input?: unknown
  subagent?: boolean
  parentToolUseId?: string
}

function chatAction(
  call: OpenAbPermissionRequest['toolCall'],
  tool: ChatCall | undefined,
  turn: ChatTurn,
) {
  const name = tool?.mcpToolName

  if (!call.toolCallId || !name || tool.subagent || tool.parentToolUseId) return
  // Codex may send only the call id, after delivering the MCP name and input.
  if (
    call.title !== 'OpenAB tool request' &&
    call.title !== `mcp.ngertiin-tools.${name}` &&
    call.title !== `mcp__ngertiin-tools__${name}`
  )
    return
  if (call.rawInput !== undefined) {
    const update = parseToolUpdate(call.toolCallId, call)

    if (update.kind !== 'tool' || !isDeepStrictEqual(update.rawInput, tool.input)) return
  }

  // Showing the question never answers it. Cross-session distribution is a separate action.
  if (name === 'request_user_decision') {
    const card = userDecisionInput.safeParse(tool.input)

    if (!card.success || card.data.about !== undefined) return
    if (turn.introduction && card.data.category !== 'preference') return

    return name
  }
  if (name === 'channel_read' && !turn.introduction) {
    const parsed = read.safeParse(tool.input)

    if (parsed.success && parsed.data.channelId === turn.channelId) return name
  }
  if (name === 'channel_post') {
    const parsed = post.safeParse(tool.input)

    if (!parsed.success || parsed.data.channelId !== turn.channelId || parsed.data.files?.length)
      return
    if (turn.introduction && parsed.data.replyTo !== undefined) return

    return name
  }
}

async function stillInChat(turn: ChatTurn, streamId: string, privateOnly = false) {
  const { teamId, ownerId, sessionId, channelId, requestId } = turn
  const [bot, channel] = await Promise.all([
    getConversationBySessionId(sessionId),
    channelId ? getConversationBySessionId(channelId) : undefined,
  ])
  const context = bot?.claudeCodePreviewContext

  if (
    !bot ||
    bot.userId !== ownerId ||
    bot.teamId !== teamId ||
    bot.archivedAt ||
    context?.activeTurnKey !== requestId ||
    context.activeTurnStreamId !== streamId ||
    context.activeTurnKind !== 'ordinary' ||
    context.activeChannelId !== channelId
  )
    return false
  if (!channelId) return context.activeTurnOrigin === 'user' && !turn.introduction
  if (
    !bot.avatar ||
    bot.kind === 'channel' ||
    channel?.kind !== 'channel' ||
    channel.teamId !== teamId ||
    channel.archivedAt ||
    channel.external ||
    !channel.agentSessionIds?.includes(sessionId)
  )
    return false
  const privateChat = isPrivateDestination(channel, turn, sessionId)

  if (privateOnly && !privateChat) return false
  if (privateChat === Boolean(context.sharedChannel)) return false
  if (channel.chiefPrivate && !privateChat) return false
  if (channel.chiefDestination || (bot.isChiefOfStaff && turn.introduction)) {
    const binding = await liveChief(turn)

    if (binding?.bot.sessionId !== sessionId || binding.dm.sessionId !== channelId) return false
  }
  if (!turn.introduction) return true

  return (
    privateChat &&
    bot.botOnboarding === 'active' &&
    context.activeTurnOrigin === 'trigger' &&
    context.activeTurnMessageId === `bot-onboarding:${sessionId}`
  )
}

/** The Bot's private tool result is not a channel post. Record only the owner's outcome. */
export async function noteChatPermissionNotGranted(
  turn: ChatTurn,
  streamId: string,
  signal: AbortSignal,
  { waitId, outcome }: UnapprovedPermission,
) {
  const { channelId, sessionId: agentId, teamId, ownerId } = turn

  if (!channelId || turn.introduction || signal.aborted) return
  const [member, active] = await Promise.all([
    getTeamMembership(ownerId, teamId),
    stillInChat(turn, streamId, true),
  ])

  if (!member || !active || signal.aborted) return
  // Match the private destination again at the write, along with the wait's dedupe key.
  const at = new Date()

  await agentConversations().updateOne(
    {
      sessionId: channelId,
      teamId,
      userId: ownerId,
      kind: 'channel',
      agentSessionIds: [agentId],
      generalAccess: 'none',
      participantIds: { $not: { $elemMatch: { $ne: ownerId } } },
      group: { $ne: true },
      archivedAt: { $exists: false },
      external: { $exists: false },
      parentSessionId: { $exists: false },
      timelineEvents: { $not: { $elemMatch: { kind: 'permission_not_granted', waitId } } },
    },
    {
      $set: { transcriptUpdatedAt: at },
      $push: pushTimelineEvent({
        kind: 'permission_not_granted',
        at,
        actorId: ownerId,
        agentId,
        waitId,
        outcome,
      }),
    },
  )
}

/** Scoped to this admitted turn. The MCP handlers still check membership and execute the call. */
export function createChatPermission(turn: ChatTurn) {
  const used = new Set<string>()

  return async (
    request: OpenAbPermissionRequest,
    tool: ChatCall | undefined,
    streamId: string,
    signal: AbortSignal,
  ) => {
    const name = chatAction(request.toolCall, tool, turn)
    const once = request.options.find((option) => option.kind === 'allow_once')

    if (!name || !once || !(await stillInChat(turn, streamId)) || signal.aborted) return
    // The first turn is one greeting and one question. Replies may span several posts.
    const key = turn.introduction ? name : request.toolCall.toolCallId

    if (used.has(key)) return
    used.add(key)

    return once
  }
}
