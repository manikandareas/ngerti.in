import { isDeepStrictEqual } from 'node:util'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { getConversationBySessionId } from './db'
import { activeRunForSession } from './run-admission'
import { changedBoardResource, workspaceBoard } from './workspace-board-store'
import type { BoardCard, BoardEvidence, BoardReport } from './workspace-board-contracts'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export async function verifyEvidence(
  card: BoardCard,
  sessionId: string,
  startedAt: Date,
  ids: string[],
): Promise<BoardEvidence | null> {
  const groupIds = [...new Set(ids)]
  const { verifyWorkspaceGoalEvidence } = await import('./workspace-goal-evidence')
  const files = groupIds.length
    ? await verifyWorkspaceGoalEvidence({
        teamId: card.teamId,
        actorId: card.ownerId,
        sessionId,
        startedAt,
        evidenceIds: groupIds,
      })
    : null

  if (files && !files.passed) return null
  if (
    card.required_artifact_name &&
    !files?.files.some(({ name }) => name === card.required_artifact_name)
  )
    return null

  return { sessionId, startedAt, groupIds, files: files?.files ?? [] }
}

export async function verifyBoardCandidate(card: BoardCard) {
  const evidence = card.candidate

  return (
    evidence &&
    (await verifyEvidence(card, evidence.sessionId, evidence.startedAt, evidence.groupIds))
  )
}

export async function reportBoardCard(ctx: PreviewToolContext, report: BoardReport) {
  const conversation = await getConversationBySessionId(ctx.sessionId)
  const live = conversation?.claudeCodePreviewContext

  if (
    !conversation ||
    conversation.userId !== ctx.userId ||
    conversation.teamId !== ctx.teamId ||
    !ctx.turnKey ||
    live?.activeTurnKey !== ctx.turnKey ||
    !(await getTeamMembership(ctx.userId, ctx.teamId))
  )
    throw new AppError(
      403,
      'board_requires_run',
      'A card report requires its current authorized run',
    )
  const scope = { ownerId: ctx.userId, teamId: ctx.teamId }
  const active = await activeRunForSession(scope.ownerId, ctx.sessionId)

  if (!active || active.actorUserId !== ctx.userId || active.streamId !== live.activeTurnStreamId)
    throw new AppError(
      403,
      'board_requires_run',
      'A card report requires its current authorized run',
    )
  const binding = {
    teamId: scope.teamId,
    $or: [{ ownerId: scope.ownerId }, { stage: 'review' as const, reviewerOwnerId: scope.ownerId }],
    'currentRun.sessionId': ctx.sessionId,
    'currentRun.streamId': active.streamId,
    stopRequested: { $ne: true },
  }
  const card = await workspaceBoard().findOne(binding)

  if (
    !card ||
    !card.currentRun ||
    (report.kind !== 'block' && (card.stage === 'review') !== (report.kind === 'review'))
  )
    throw new AppError(
      403,
      'board_requires_run',
      'This action is unavailable in the current card run',
    )
  if (report.kind === 'submit') {
    report.artifact_ids = [...new Set(report.artifact_ids)]
    if (
      !(await verifyEvidence(card, ctx.sessionId, card.currentRun.startedAt, report.artifact_ids))
    )
      throw new AppError(
        409,
        'board_invalid_evidence',
        'Publish the required file and use download IDs from this run',
      )
  }
  if (card.report && isDeepStrictEqual(card.report, report)) return { submitted: true }
  if (card.report) throw changedBoardResource()
  const saved = await workspaceBoard().updateOne(
    { ...binding, _id: card._id, revision: card.revision },
    {
      $set: { report, updatedAt: new Date() },
      $inc: { revision: 1 },
    },
  )

  if (!saved.modifiedCount) throw changedBoardResource()

  return { submitted: true }
}
