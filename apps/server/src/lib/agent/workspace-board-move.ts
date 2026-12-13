import { AppError } from '@/lib/errors'
import {
  cardView,
  changedBoardResource,
  emitBoardChange,
  getBoardBot,
  recordBoardActivity,
  requireWritableBoard,
  resolveUserDisplayName,
  workspaceBoard,
  workspaceBoardColumns,
  workspaceBoardComments,
  workspaceBoards,
} from './workspace-board-store'
import type { BoardCard, BoardScope, moveBoardCardSchema } from './workspace-board-contracts'
import type { z } from 'zod'

import {
  findBoardCardWithBoard,
  nextColumnOrder,
  boardPrerequisites,
  unlinkDependents,
  signalCardChangedByPerson,
} from './workspace-board-card-data'

export async function moveBoardCard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  input: z.infer<typeof moveBoardCardSchema>,
  actor?: { type: 'user' | 'bot'; id: string; name: string },
) {
  const { board: sourceBoard, card } = await findBoardCardWithBoard(scope, boardId, cardId, true)

  if (card.revision !== input.expected_revision) throw changedBoardResource()

  const destBoardId = input.target_board_id ?? boardId
  const crossBoard = destBoardId !== boardId
  const destBoard = crossBoard ? await requireWritableBoard(scope, destBoardId) : sourceBoard

  if (crossBoard) {
    if (card.currentRun) {
      throw new AppError(
        409,
        'board_card_running',
        'Stop the running Bot before moving this card to another board',
      )
    }
    if (
      card.startRequested &&
      card.ownerId !== scope.ownerId &&
      scope.teamRole !== 'ADMINISTRATOR'
    ) {
      throw new AppError(
        403,
        'board_owner_required',
        'Only the execution owner can move a queued card to another board',
      )
    }
    if (
      sourceBoard.visibility === 'team' &&
      destBoard.visibility === 'private' &&
      card.ownerId !== scope.ownerId &&
      card.createdBy !== scope.ownerId &&
      scope.teamRole !== 'ADMINISTRATOR'
    ) {
      throw new AppError(
        403,
        'board_move_forbidden',
        'Only the ticket owner or an administrator can move a team ticket to a private board',
      )
    }
  }

  const targetColumn = await workspaceBoardColumns().findOne({
    _id: input.column_id,
    boardId: destBoardId,
  })

  if (!targetColumn) throw new AppError(404, 'board_column_not_found', 'Target column not found')

  const order = input.order ?? (await nextColumnOrder(destBoardId, targetColumn._id))
  const columnChanged = card.columnId !== targetColumn._id || crossBoard
  const nextIsDone = card.currentRun ? card.isDone : targetColumn.category === 'done'
  const updates: Partial<BoardCard> = {
    boardId: destBoardId,
    columnId: targetColumn._id,
    order,
    isDone: nextIsDone,
    // Reopening a done card into an active column resets stage so the worker runs next.
    ...(card.isDone && !nextIsDone && !card.currentRun ? { stage: 'work' } : {}),
    // Prerequisites are board-scoped, so links cannot follow the card to another board.
    ...(crossBoard ? { dependency_ids: [] } : {}),
    updatedAt: new Date(),
  }

  if (crossBoard) {
    const seqDoc = await workspaceBoards().findOneAndUpdate(
      { _id: destBoardId },
      { $inc: { nextSequence: 1 } },
      { returnDocument: 'before' },
    )
    const nextNumber = seqDoc?.nextSequence ?? destBoard.nextSequence ?? 1

    updates.number = nextNumber
    updates.key = `${seqDoc?.keyPrefix ?? destBoard.keyPrefix}-${nextNumber}`
  }

  let autoStarted = false

  if (
    columnChanged &&
    targetColumn.autoStart &&
    card.runState === 'idle' &&
    !card.startRequested &&
    card.assignee_agent_id
  ) {
    const bot = await getBoardBot(scope, card.assignee_agent_id).catch(() => null)

    if (bot) {
      const prereqs = await boardPrerequisites({
        teamId: scope.teamId,
        boardId: destBoardId,
        dependency_ids: crossBoard ? [] : card.dependency_ids,
      }).catch(() => [])

      updates.ownerId = scope.ownerId
      updates.stage = 'work'
      updates.startRequested = true
      updates.runState = prereqs.some((p) => !p.isDone) ? 'waiting_deps' : 'queued'
      autoStarted = true
    }
  }

  const saved = await workspaceBoard().findOneAndUpdate(
    { _id: cardId, boardId, revision: input.expected_revision },
    {
      $set: updates,
      ...(autoStarted ? { $unset: { blocker: '', outcomeUnknown: '', nextAttemptAt: '' } } : {}),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) throw changedBoardResource()

  if (crossBoard) {
    await Promise.all([
      workspaceBoardComments().updateMany({ cardId }, { $set: { boardId: destBoardId } }),
      unlinkDependents(boardId, cardId),
    ])
  }

  if (columnChanged) {
    const actorName = actor?.name ?? (await resolveUserDisplayName(scope.ownerId))

    await recordBoardActivity({
      boardId: destBoardId,
      cardId,
      teamId: scope.teamId,
      authorType: actor?.type ?? 'user',
      authorId: actor?.id ?? scope.ownerId,
      authorName: actorName,
      body: autoStarted
        ? `moved to ${targetColumn.name} (autoStart triggered)`
        : `moved to ${targetColumn.name}`,
    })
  }

  emitBoardChange(destBoard, cardId)
  if (crossBoard) emitBoardChange(sourceBoard, cardId)
  signalCardChangedByPerson(
    scope,
    saved,
    actor,
    'moved',
    `card:${cardId}:${String(saved.revision)}`,
  )

  return cardView(saved)
}
