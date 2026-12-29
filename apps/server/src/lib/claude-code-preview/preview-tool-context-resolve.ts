// A signed turn binding identifies which stored capabilities the caller can use.
import { getConversationBySessionId } from '@/lib/agent/db'
import { boundTurnStream } from '@/lib/agent/verified-turn'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'

import type { PreviewToolContext } from './preview-tool-context'

export async function resolvePreviewToolContext(args: {
  userId: string
  conversationOwnerUserId?: string
  teamId: string
  sessionId: string
  turn?: import('./mcp-token').PreviewTurnBinding
}): Promise<PreviewToolContext> {
  const [conversation, thread] = await Promise.all([
    getConversationBySessionId(args.sessionId),
    getSlackAgentThreadBySessionId(args.sessionId).catch(() => null),
  ])
  const stored = conversation?.claudeCodePreviewContext
  const streamId = boundTurnStream(stored, args.turn)
  const context = streamId ? stored : undefined

  return {
    userId: args.userId,
    ...(args.conversationOwnerUserId
      ? { conversationOwnerUserId: args.conversationOwnerUserId }
      : {}),
    teamId: args.teamId,
    sessionId: args.sessionId,
    ...(context?.activeTurnKey ? { turnKey: context.activeTurnKey, streamId } : {}),
    ...(context?.activeChannelId ? { activeChannelId: context.activeChannelId } : {}),
    ...(context?.sharedChannel ? { sharedChannel: true } : {}),
    ...(context?.activeChannelId &&
    !context.sharedChannel &&
    !context.groupRoutineChannelId &&
    context.activeTurnKind === 'ordinary' &&
    conversation?.avatar &&
    conversation.userId === args.userId &&
    (context.workPostIndices?.length || context.activeTaskReportId)
      ? { dmPostIndices: context.workPostIndices ?? [] }
      : {}),
    ...(context?.activeTurnOrigin ? { turnOrigin: context.activeTurnOrigin } : {}),
    ...(context?.activeTurnKey && context.groupRoutineChannelId
      ? { groupRoutineChannelId: context.groupRoutineChannelId }
      : {}),
    ...(context?.localTools === true ? { localTools: true } : {}),
    ...(context?.secretCard === true ? { secretCard: true } : {}),
    locale: conversation?.metadata?.locale ?? 'en',
    ...(context?.diagramId ? { diagramId: context.diagramId } : {}),
    ...(thread
      ? {
          slackThread: {
            teamId: thread.slackWorkspaceId,
            channelId: thread.slackChannelId,
            threadTs: thread.slackThreadTs,
          },
        }
      : {}),
  }
}
