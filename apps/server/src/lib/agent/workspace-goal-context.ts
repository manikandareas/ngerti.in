import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { agentMessages, getReadableConversation } from './db'
import { canReplyIn } from './devices/conversation-computer'
import { activeRunForSession } from './run-admission'
import { directGoalSource } from './workspace-group-goals'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { WorkspaceGoal } from './workspace-goals'

export const workspaceGoals = () => db().collection<WorkspaceGoal>('agent_workspace_goals')

export async function liveGoalTurn(ctx: PreviewToolContext) {
  const conversation = await getReadableConversation(ctx.sessionId, ctx.userId, ctx.teamId)
  const context = conversation?.claudeCodePreviewContext
  const sourceMessageId = context?.activeTurnMessageId

  if (
    !conversation ||
    conversation.teamId !== ctx.teamId ||
    !ctx.turnKey ||
    context?.activeTurnKey !== ctx.turnKey ||
    !sourceMessageId ||
    !(await canReplyIn(conversation, ctx.userId))
  ) {
    throw new AppError(403, 'goal_requires_user_turn', 'Goals require a verified active turn')
  }

  const scope = { teamId: ctx.teamId, sessionId: ctx.sessionId, ownerId: conversation.userId }
  const run = await activeRunForSession(scope.ownerId, scope.sessionId)
  const source = await agentMessages().findOne(
    { sessionId: scope.sessionId, userId: scope.ownerId, messageId: sourceMessageId, role: 'user' },
    { projection: { turnKind: 1, metadata: 1 } },
  )

  if (
    !run ||
    run.streamId !== ctx.streamId ||
    run.streamId !== context.activeTurnStreamId ||
    run.actorUserId !== ctx.userId ||
    !run.startedAt ||
    (!source && context.activeTurnKind !== 'proactive') ||
    source?.turnKind === 'plan-approval'
  ) {
    throw new AppError(403, 'goal_requires_user_turn', 'Goals require a verified active turn')
  }

  const human =
    context.activeTurnOrigin === 'user' &&
    !!source &&
    (!source.metadata || source.metadata.sender?.type === 'user')
  const directSource =
    !human && source && ctx.userId === scope.ownerId
      ? await directGoalSource(scope.teamId, scope.sessionId, scope.ownerId, source.metadata)
      : null

  return {
    scope,
    sourceMessageId: directSource ?? sourceMessageId,
    streamId:
      context.activeTurnKind === 'proactive'
        ? (context.proactiveSourceStreamId ?? run.streamId)
        : run.streamId,
    startedAt: new Date(run.startedAt),
    human: human || directSource !== null,
    notice: source?.metadata,
  }
}
