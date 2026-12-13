import { randomUUID } from 'node:crypto'
import { getReadableConversation } from './db'
import {
  accessibleBoardFilter,
  boardView,
  cardView,
  columnView,
  commentView,
  emitBoardChange,
  ensureDefaultBoard,
  listBoardColumns,
  listBoardResources,
  requireBoard,
  resolveUserDisplayName,
  workspaceBoard,
  workspaceBoardComments,
  workspaceBoards,
} from './workspace-board-store'
import type {
  BoardCard,
  BoardComment,
  BoardScope,
  newBoardCommentSchema,
} from './workspace-board-contracts'
import type { z } from 'zod'

import {
  findBoardCardWithBoard,
  findBoardCard,
  signalCardChangedByPerson,
} from './workspace-board-card-data'

export async function getBoardDetail(scope: BoardScope, boardId?: string) {
  const targetBoard = boardId ? await requireBoard(scope, boardId) : await ensureDefaultBoard(scope)
  const [boards, columns, cards, resources] = await Promise.all([
    workspaceBoards()
      .find(accessibleBoardFilter(scope))
      .sort({ visibility: -1, isDefault: -1, createdAt: 1 })
      .toArray(),
    listBoardColumns(targetBoard._id),
    workspaceBoard()
      .find({ boardId: targetBoard._id, teamId: scope.teamId, archivedAt: { $eq: null } })
      .sort({ order: 1, createdAt: -1 })
      .toArray(),
    listBoardResources(scope),
  ])

  return {
    board: boardView(targetBoard),
    boards: boards.map(boardView),
    columns: columns.map(columnView),
    cards: cards.map((card) => cardView(card)),
    ...resources,
  }
}

export async function getBoardTrayActivity(scope: BoardScope) {
  const boards = await workspaceBoards()
    .find(accessibleBoardFilter(scope), { projection: { _id: 1 } })
    .toArray()
  const boardIds = boards.map((b) => b._id)

  if (!boardIds.length) return { attention: [], working: [] }

  const ownedExecutionFilter = {
    $or: [
      { stage: { $ne: 'review' as const }, ownerId: scope.ownerId },
      { stage: 'review' as const, reviewerOwnerId: scope.ownerId },
      {
        stage: 'review' as const,
        ownerId: scope.ownerId,
        $or: [{ reviewerOwnerId: null }, { reviewerOwnerId: { $exists: false } }],
      },
    ],
  }
  const projection = {
    _id: 1,
    boardId: 1,
    key: 1,
    title: 1,
    runState: 1,
    outcomeUnknown: 1,
    stopRequested: 1,
    currentRun: 1,
    startRequested: 1,
    stage: 1,
    workSessionId: 1,
    reviewSessionId: 1,
    workStarted: 1,
    reviewStarted: 1,
    updatedAt: 1,
  } as const

  const [attentionCards, workingCards] = await Promise.all([
    workspaceBoard()
      .find(
        {
          teamId: scope.teamId,
          boardId: { $in: boardIds },
          archivedAt: { $eq: null },
          $and: [
            ownedExecutionFilter,
            {
              $or: [
                { outcomeUnknown: true },
                { startRequested: false, runState: { $in: ['blocked', 'unknown'] } },
              ],
            },
          ],
        },
        { projection },
      )
      .sort({ updatedAt: -1 })
      .limit(20)
      .toArray(),
    workspaceBoard()
      .find(
        {
          teamId: scope.teamId,
          boardId: { $in: boardIds },
          archivedAt: { $eq: null },
          startRequested: true,
          ...ownedExecutionFilter,
        },
        { projection },
      )
      .sort({ updatedAt: -1 })
      .limit(20)
      .toArray(),
  ])

  const toTrayItem = (card: BoardCard) => {
    const runStatus = card.outcomeUnknown
      ? 'unknown'
      : card.stopRequested
        ? 'cancel_requested'
        : card.currentRun
          ? 'running'
          : card.startRequested
            ? card.runState === 'waiting_deps'
              ? 'waiting_deps'
              : 'queued'
            : 'blocked'
    const sessionId =
      card.stage === 'review'
        ? card.reviewStarted
          ? card.reviewSessionId
          : null
        : card.workStarted
          ? card.workSessionId
          : null

    return {
      board_id: card.boardId,
      card_id: card._id,
      key: card.key,
      title: card.title,
      stage: card.stage,
      run_status: runStatus,
      session_id: sessionId,
      updated_at: card.updatedAt.toISOString(),
    }
  }

  return {
    attention: attentionCards.map(toTrayItem),
    working: workingCards.map(toTrayItem),
  }
}

export async function getBoardCardDetail(scope: BoardScope, boardId: string, cardId: string) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId)
  const [columns, comments, canWork, canReview] = await Promise.all([
    listBoardColumns(boardId),
    workspaceBoardComments().find({ cardId: card._id, boardId }).sort({ createdAt: 1 }).toArray(),
    card.workStarted && card.workSessionId
      ? getReadableConversation(card.workSessionId, scope.ownerId, scope.teamId).then(Boolean)
      : Promise.resolve(false),
    card.reviewStarted && card.reviewSessionId
      ? getReadableConversation(card.reviewSessionId, scope.ownerId, scope.teamId).then(Boolean)
      : Promise.resolve(false),
  ])

  return {
    board: boardView(board),
    columns: columns.map(columnView),
    card: cardView(card, { canOpenWorkSession: canWork, canOpenReviewSession: canReview }),
    comments: comments.map(commentView),
  }
}

export async function listBoardComments(scope: BoardScope, boardId: string, cardId: string) {
  await findBoardCard(scope, boardId, cardId)
  const comments = await workspaceBoardComments()
    .find({ cardId, boardId })
    .sort({ createdAt: 1 })
    .toArray()

  return comments.map(commentView)
}

export async function addBoardComment(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  input: z.infer<typeof newBoardCommentSchema>,
  actor?: { type: 'user' | 'bot'; id: string; name: string },
) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId)
  const authorName = actor?.name ?? (await resolveUserDisplayName(scope.ownerId))
  const now = new Date()
  const doc: BoardComment = {
    _id: randomUUID(),
    boardId,
    cardId,
    teamId: scope.teamId,
    kind: 'comment',
    authorType: actor?.type ?? 'user',
    authorId: actor?.id ?? scope.ownerId,
    authorName,
    body: input.body,
    mentions: input.mentions,
    createdAt: now,
    updatedAt: now,
  }

  await workspaceBoardComments().insertOne(doc)
  emitBoardChange(board, cardId)
  const mentionedBotIds =
    actor?.type === 'bot'
      ? []
      : [...new Set(input.mentions.filter((m) => m.type === 'bot').map((m) => m.id))]

  // A mentioned Bot is already woken by the mention itself.
  if (!card.assignee_agent_id || !mentionedBotIds.includes(card.assignee_agent_id))
    signalCardChangedByPerson(scope, card, actor, 'commented on', `card_comment:${doc._id}`)

  return {
    comment: commentView(doc),
    card,
    mentionedBotIds,
  }
}
