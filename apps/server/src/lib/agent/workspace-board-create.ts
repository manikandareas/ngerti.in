import { randomUUID } from 'node:crypto'
import { MongoServerError } from 'mongodb'
import { AppError } from '@/lib/errors'
import { getConversationBySessionId } from './db'
import { requireProject } from './projects/store'
import {
  cardView,
  emitBoardChange,
  getBoardBot,
  listBoardColumns,
  recordBoardActivity,
  requireWritableBoard,
  resolveUserDisplayName,
  workspaceBoard,
  workspaceBoards,
} from './workspace-board-store'
import type { BoardCard, BoardColumn, BoardScope, newBoardCard } from './workspace-board-contracts'
import type { z } from 'zod'

import { boardPrerequisites, nextColumnOrder } from './workspace-board-card-data'

export async function createBoardCard(
  scope: BoardScope,
  boardId: string,
  input: z.infer<typeof newBoardCard>,
  actor?: { type: 'user' | 'bot'; id: string; name: string },
) {
  const board = await requireWritableBoard(scope, boardId)
  const id = input.id ?? randomUUID()
  const dependencyIds = [...new Set(input.dependency_ids)]

  if (
    dependencyIds.includes(id) ||
    (input.assignee_agent_id && input.assignee_agent_id === input.reviewer_agent_id)
  ) {
    throw new AppError(
      400,
      'invalid_board_assignment',
      'Choose distinct Bots and existing prerequisite cards',
    )
  }

  const existing = await workspaceBoard().findOne({
    _id: id,
    boardId,
    teamId: scope.teamId,
    archivedAt: { $eq: null },
  })

  if (existing) return cardView(existing)

  const columns = await listBoardColumns(boardId)
  const targetColumn: BoardColumn | undefined = input.column_id
    ? columns.find((c) => c._id === input.column_id)
    : columns[0]

  if (!targetColumn) {
    throw new AppError(404, 'board_column_not_found', 'Column not found')
  }

  const projectId =
    input.project_id === undefined ? (board.defaultProjectId ?? null) : input.project_id

  if (projectId) {
    await requireProject(scope, projectId)
  }

  let linkedSession: string | null = null

  if (input.link_session_id) {
    const linked = await getConversationBySessionId(input.link_session_id)

    if (
      !linked ||
      linked.archivedAt ||
      linked.teamId !== scope.teamId ||
      linked.userId !== scope.ownerId ||
      linked.kind === 'channel' ||
      !linked.parentSessionId ||
      (input.assignee_agent_id && linked.parentSessionId !== input.assignee_agent_id)
    ) {
      throw new AppError(400, 'invalid_board_link_session', 'Linked task session is unavailable')
    }
    linkedSession = linked.sessionId
  }

  const [worker, reviewer, prerequisites, order, creatorName] = await Promise.all([
    input.assignee_agent_id ? getBoardBot(scope, input.assignee_agent_id) : null,
    input.reviewer_agent_id ? getBoardBot(scope, input.reviewer_agent_id) : null,
    boardPrerequisites({ teamId: scope.teamId, boardId, dependency_ids: dependencyIds }),
    nextColumnOrder(boardId, targetColumn._id),
    actor ? Promise.resolve(actor.name) : resolveUserDisplayName(scope.ownerId),
  ])

  // Increment sequence only after all validations pass to avoid burning ticket numbers.
  const seqDoc = await workspaceBoards().findOneAndUpdate(
    { _id: boardId },
    { $inc: { nextSequence: 1 } },
    { returnDocument: 'before' },
  )

  const number = seqDoc?.nextSequence ?? board.nextSequence ?? 1
  const key = `${seqDoc?.keyPrefix ?? board.keyPrefix}-${number}`
  const hasUnfinishedDeps = prerequisites.some((item) => !item.isDone)
  const shouldAutoStart = Boolean(targetColumn.autoStart && worker)

  const now = new Date()
  const card: BoardCard = {
    _id: id,
    boardId,
    teamId: scope.teamId,
    ownerId: scope.ownerId,
    createdBy: actor?.id ?? scope.ownerId,
    createdByName: creatorName,
    key,
    number,
    columnId: targetColumn._id,
    order,
    isDone: targetColumn.category === 'done',
    title: input.title,
    instruction: input.instruction,
    priority: input.priority,
    projectId,
    assignee_agent_id: worker ? input.assignee_agent_id : null,
    assigneeName: worker?.title ?? null,
    reviewer_agent_id: reviewer ? input.reviewer_agent_id : null,
    reviewerName: reviewer?.title ?? null,
    reviewerOwnerId: reviewer ? scope.ownerId : null,
    dependency_ids: dependencyIds,
    required_artifact_name: input.required_artifact_name,
    // Lazy Task creation: remains null until execution starts unless explicitly linked from an existing Task.
    workSessionId: linkedSession,
    reviewSessionId: null,
    ...(linkedSession ? { workStarted: true } : {}),
    revision: 1,
    runState: shouldAutoStart ? (hasUnfinishedDeps ? 'waiting_deps' : 'queued') : 'idle',
    stage: 'work',
    startRequested: shouldAutoStart,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  try {
    await workspaceBoard().insertOne(card)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      const raced = await workspaceBoard().findOne({
        _id: id,
        boardId,
        teamId: scope.teamId,
        archivedAt: { $eq: null },
      })

      if (raced) return cardView(raced)
      throw new AppError(409, 'board_card_exists', 'A card with this ID already exists')
    }
    throw error
  }
  await recordBoardActivity({
    boardId,
    cardId: card._id,
    teamId: scope.teamId,
    authorType: actor?.type ?? 'user',
    authorId: actor?.id ?? scope.ownerId,
    authorName: creatorName,
    body: shouldAutoStart
      ? `created the ticket in ${targetColumn.name} (autoStart enabled)`
      : `created the ticket in ${targetColumn.name}`,
  })
  emitBoardChange(board, card._id)

  return cardView(card)
}
