import type { AgentConversation } from '@/lib/agent/db'

import { announceWork } from '@/lib/agent/work-events'
import { deliveredWorkId } from '@/lib/agent/work-prompts'
import { clearConversationPreviewLocalTools, setConversationPreviewContext } from '@/lib/agent/db'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { answerHumanTurn } from '@/lib/agent/plan-decision'
import { botAudience } from './bot-turn-context'
import { traceAgentChatError } from './trace'
import type { PreviewChatTurnArgs } from './chat-preview-turn'

/**
 * The per-turn context which MCP handlers read back. A Group Routine's channel
 * scope and a client losing its local tool capability must be durable.
 */
export async function persistPreviewTurnContext(
  args: PreviewChatTurnArgs,
  requestId: string,
  audience: Awaited<ReturnType<typeof botAudience>>['audience'] = {},
  conversation?: AgentConversation | null,
): Promise<void> {
  if (args.humanTurn) await answerHumanTurn(args)
  const lastUser = args.messages.findLast((message) => message.role === 'user')
  let workPrompt =
    !args.resume &&
    lastUser &&
    deliveredWorkId(lastUser.id, parseMessageMetadata(lastUser.metadata)?.source)

  if (
    conversation?.delegation?.flow &&
    !args.resume &&
    args.humanTurn &&
    lastUser &&
    !args.decisionReplyTo
  ) {
    const { recordDirectWork } = await import('@/lib/agent/work-chat')

    workPrompt = await recordDirectWork(conversation, args.actorUserId ?? args.userId, lastUser.id)
  }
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
    // The origin may still be loading its first card and cannot match a child-only hint yet.
    if (workPrompt && conversation?.delegation?.flow && conversation.delegation.originId)
      void announceWork(args.teamId, conversation.delegation.originId)

    return
  } catch (err: unknown) {
    traceAgentChatError('agent.chat.preview_context.error', err, args.run.trace, {})
    if (
      workPrompt ||
      conversation?.delegation?.flow ||
      args.groupRoutineChannelId ||
      args.run.proactive ||
      audience.activeChannelId
    )
      throw err
  }
  // A stale `true` left by an earlier turn is this turn's own answer anyway.
  if (args.localToolsEnabled) return
  // This client runs no local tools, so it must not inherit an earlier Desktop
  // turn's capability. If the revoke cannot land either, the turn stops rather
  // than run with a capability nothing can substantiate.
  await clearConversationPreviewLocalTools(args.sessionId, args.teamId)
}
