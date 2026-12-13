import { AppError } from '@/lib/errors'
import { requireProject } from './projects/store'
import {
  cardView,
  changedBoardResource,
  emitBoardChange,
  getBoardBot,
  recordBoardActivity,
  resolveUserDisplayName,
  workspaceBoard,
  workspaceBoardComments,
} from './workspace-board-store'
import type { BoardCard, BoardScope, updateBoardCardSchema } from './workspace-board-contracts'
import type { z } from 'zod'

import {
  findBoardCardWithBoard,
  assertNoDependencyCycle,
  boardPrerequisites,
  unlinkDependents,
  signalCardChangedByPerson,
} from './workspace-board-card-data'

export async function updateBoardCard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  input: z.infer<typeof updateBoardCardSchema>,
  actor?: { type: 'user' | 'bot'; id: string; name: string },
) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId, true)

  if (card.revision !== input.expected_revision) throw changedBoardResource()

  const executionSensitiveEdit =
    (input.title !== undefined && input.title !== card.title) ||
    (input.instruction !== undefined && input.instruction !== card.instruction) ||
    (input.project_id !== undefined && input.project_id !== card.projectId) ||
    (input.required_artifact_name !== undefined &&
      input.required_artifact_name !== card.required_artifact_name) ||
    input.dependency_ids !== undefined

  if (
    (card.startRequested || card.currentRun) &&
    card.ownerId !== scope.ownerId &&
    executionSensitiveEdit
  ) {
    throw new AppError(
      403,
      'board_owner_required',
      'Only the execution owner can edit instructions or inputs while a card is queued or running',
    )
  }

  const nextAssigneeId =
    input.assignee_agent_id !== undefined ? input.assignee_agent_id : card.assignee_agent_id
  const nextReviewerId =
    input.reviewer_agent_id !== undefined ? input.reviewer_agent_id : card.reviewer_agent_id

  if (nextAssigneeId && nextAssigneeId === nextReviewerId) {
    throw new AppError(400, 'invalid_board_assignment', 'Assignee and reviewer must be distinct')
  }

  if (
    card.currentRun &&
    ((input.assignee_agent_id !== undefined &&
      input.assignee_agent_id !== card.assignee_agent_id) ||
      (input.reviewer_agent_id !== undefined && input.reviewer_agent_id !== card.reviewer_agent_id))
  ) {
    throw new AppError(409, 'board_card_running', 'Stop the running Bot before reassigning')
  }

  const updates: Partial<BoardCard> = { updatedAt: new Date() }
  const unsets: Record<string, ''> = {}
  const activityNotes: string[] = []

  if (input.title !== undefined && input.title !== card.title) {
    updates.title = input.title
    activityNotes.push('updated the title')
  }
  if (input.instruction !== undefined && input.instruction !== card.instruction) {
    updates.instruction = input.instruction
    activityNotes.push('updated instructions')
  }
  if (input.priority !== undefined && input.priority !== card.priority) {
    updates.priority = input.priority
    activityNotes.push(`set priority to ${input.priority}`)
  }
  if (input.project_id !== undefined && input.project_id !== card.projectId) {
    if (input.project_id) await requireProject(scope, input.project_id)
    updates.projectId = input.project_id
    activityNotes.push(input.project_id ? 'linked a project' : 'unlinked project')
  }
  if (input.assignee_agent_id !== undefined && input.assignee_agent_id !== card.assignee_agent_id) {
    if (input.assignee_agent_id) {
      const bot = await getBoardBot(scope, input.assignee_agent_id)

      updates.assignee_agent_id = input.assignee_agent_id
      updates.assigneeName = bot.title
      updates.ownerId = scope.ownerId
      // Reset prior work task binding so the newly assigned Bot creates its own task.
      updates.workSessionId = null
      unsets.workStarted = ''
      activityNotes.push(`assigned to ${bot.title}`)
    } else {
      updates.assignee_agent_id = null
      updates.assigneeName = null
      updates.workSessionId = null
      unsets.workStarted = ''
      activityNotes.push('removed assignee')
    }
  }
  if (input.reviewer_agent_id !== undefined && input.reviewer_agent_id !== card.reviewer_agent_id) {
    if (input.reviewer_agent_id) {
      const rev = await getBoardBot(scope, input.reviewer_agent_id)

      updates.reviewer_agent_id = input.reviewer_agent_id
      updates.reviewerName = rev.title
      updates.reviewerOwnerId = scope.ownerId
      updates.reviewSessionId = null
      unsets.reviewStarted = ''
      activityNotes.push(`set reviewer to ${rev.title}`)
    } else {
      updates.reviewer_agent_id = null
      updates.reviewerName = null
      updates.reviewerOwnerId = null
      updates.reviewSessionId = null
      unsets.reviewStarted = ''
      activityNotes.push('removed reviewer')
    }
  }
  if (input.dependency_ids !== undefined) {
    const depIds = [...new Set(input.dependency_ids)]

    await assertNoDependencyCycle(scope.teamId, boardId, cardId, depIds)
    const prereqs = await boardPrerequisites({
      teamId: scope.teamId,
      boardId,
      dependency_ids: depIds,
    })

    updates.dependency_ids = depIds
    if (card.startRequested && !card.currentRun && card.stage === 'work') {
      updates.runState = prereqs.some((p) => !p.isDone) ? 'waiting_deps' : 'queued'
    }
  }
  if (input.required_artifact_name !== undefined) {
    updates.required_artifact_name = input.required_artifact_name
  }
  if (input.starred !== undefined) updates.starred = input.starred
  if (input.archived !== undefined) {
    if (input.archived && card.currentRun) {
      throw new AppError(409, 'board_card_running', 'Stop the running Bot before archiving')
    }
    if (
      input.archived &&
      card.startRequested &&
      card.ownerId !== scope.ownerId &&
      scope.teamRole !== 'ADMINISTRATOR'
    ) {
      throw new AppError(
        403,
        'board_owner_required',
        'Only the execution owner can archive a queued card',
      )
    }
    updates.archivedAt = input.archived ? new Date() : null
    if (input.archived) {
      updates.startRequested = false
      updates.runState = 'idle'
    }
  }

  const saved = await workspaceBoard().findOneAndUpdate(
    { _id: cardId, boardId, revision: input.expected_revision },
    {
      $set: updates,
      ...(Object.keys(unsets).length ? { $unset: unsets } : {}),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) throw changedBoardResource()

  if (input.archived) {
    await unlinkDependents(boardId, cardId)
  }

  if (activityNotes.length) {
    const actorName = actor?.name ?? (await resolveUserDisplayName(scope.ownerId))

    await recordBoardActivity({
      boardId,
      cardId,
      teamId: scope.teamId,
      authorType: actor?.type ?? 'user',
      authorId: actor?.id ?? scope.ownerId,
      authorName: actorName,
      body: activityNotes.join(', '),
    })
  }
  emitBoardChange(board, cardId)
  signalCardChangedByPerson(
    scope,
    saved,
    actor,
    'edited',
    `card:${cardId}:${String(saved.revision)}`,
  )

  return cardView(saved)
}

export async function deleteBoardCard(scope: BoardScope, boardId: string, cardId: string) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId, true)

  if (card.currentRun) {
    throw new AppError(409, 'board_card_running', 'Stop the running Bot before deleting this card')
  }
  if (card.startRequested && card.ownerId !== scope.ownerId && scope.teamRole !== 'ADMINISTRATOR') {
    throw new AppError(
      403,
      'board_owner_required',
      'Only the execution owner can delete a queued card',
    )
  }
  await Promise.all([
    workspaceBoard().deleteOne({ _id: cardId, boardId }),
    workspaceBoardComments().deleteMany({ cardId, boardId }),
    unlinkDependents(boardId, cardId),
  ])
  emitBoardChange(board, cardId)

  return { deleted: true }
}
