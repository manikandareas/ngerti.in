import { hasChiefRole } from '@/lib/agent/chief-store'
import { getConversationBySessionId } from '@/lib/agent/db'
import { ensureDefaultBoard, workspaceBoards } from '@/lib/agent/workspace-board'
import { accessibleBoardFilter } from '@/lib/agent/workspace-board-store'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import type { PreviewToolContext } from '../preview-tool-context'

export async function authorizeBoardTool(ctx: PreviewToolContext, requireChief = false) {
  const conversation = await getConversationBySessionId(ctx.sessionId)
  const membership =
    conversation && !conversation.archivedAt
      ? await getTeamMembership(ctx.userId, ctx.teamId)
      : null

  if (
    !conversation ||
    conversation.archivedAt ||
    conversation.userId !== ctx.userId ||
    conversation.teamId !== ctx.teamId ||
    !membership
  ) {
    throw new AppError(403, 'board_forbidden', 'Board tool requires an authorized team session')
  }
  if (requireChief && !(await hasChiefRole(conversation, ctx))) {
    throw new AppError(
      403,
      'board_chief_required',
      'Only the Chief of Staff can manage board structure and columns',
    )
  }
  const actorId = conversation.parentSessionId ?? conversation.sessionId
  const parent = conversation.parentSessionId
    ? await getConversationBySessionId(conversation.parentSessionId).catch(() => null)
    : null

  return {
    scope: { teamId: ctx.teamId, ownerId: ctx.userId, teamRole: membership.role },
    conversation,
    actor: {
      type: 'bot' as const,
      id: actorId,
      name: parent?.title || conversation.title || 'Bot',
    },
  }
}

export async function resolveBoardId(
  scope: { teamId: string; ownerId: string },
  conversation: Awaited<ReturnType<typeof getConversationBySessionId>>,
  explicitBoardId?: string,
) {
  if (explicitBoardId) return explicitBoardId
  const projectId = conversation?.workspace?.projectId

  if (projectId) {
    const matched = await workspaceBoards().findOne({
      ...accessibleBoardFilter(scope),
      defaultProjectId: projectId,
    })

    if (matched) return matched._id
  }
  const fallback = await ensureDefaultBoard(scope)

  return fallback._id
}
