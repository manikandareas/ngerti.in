import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { requireProject } from './projects/store'
import type {
  Board,
  BoardScope,
  newBoardSchema,
  updateBoardSchema,
} from './workspace-board-contracts'
import type { z } from 'zod'

import {
  workspaceBoards,
  accessibleBoardFilter,
  isDuplicateKeyError,
  emitBoardChange,
  changedBoardResource,
  workspaceBoard,
} from './workspace-board-data'
import {
  listBoardResources,
  ensureDefaultBoard,
  seedBoardColumns,
  requireWritableBoard,
} from './workspace-board-access'
import { boardView, deriveKeyPrefix, columnView } from './workspace-board-views'

export async function listBoards(scope: BoardScope) {
  const [initialBoards, resources] = await Promise.all([
    workspaceBoards()
      .find(accessibleBoardFilter(scope))
      .sort({ visibility: -1, isDefault: -1, createdAt: 1 })
      .toArray(),
    listBoardResources(scope),
  ])
  let boards = initialBoards

  if (!boards.some((b) => b.visibility === 'team')) {
    const defaultBoard = await ensureDefaultBoard(scope)

    if (!boards.some((b) => b._id === defaultBoard._id)) {
      boards = [defaultBoard, ...boards]
    }
  }

  return {
    boards: boards.map(boardView),
    ...resources,
  }
}

export async function createBoard(scope: BoardScope, input: z.infer<typeof newBoardSchema>) {
  if (input.visibility === 'team' && scope.teamRole === 'VIEWER') {
    throw new AppError(403, 'board_read_only', 'Viewers cannot create Team boards')
  }
  if (input.default_project_id) {
    await requireProject(scope, input.default_project_id)
  }
  const now = new Date()
  const id = input.id ?? randomUUID()
  const board: Board = {
    _id: id,
    teamId: scope.teamId,
    ownerId: scope.ownerId,
    visibility: input.visibility,
    name: input.name,
    keyPrefix: input.key_prefix ?? deriveKeyPrefix(input.name),
    nextSequence: 1,
    description: input.description ?? null,
    defaultProjectId: input.default_project_id ?? null,
    isDefault: false,
    starred: false,
    archivedAt: null,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }

  try {
    await workspaceBoards().insertOne(board)
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(409, 'board_already_exists', 'A board with this ID already exists')
    }
    throw error
  }
  const columns = await seedBoardColumns(board._id, scope.teamId, input.template)

  emitBoardChange(board)

  return {
    board: boardView(board),
    columns: columns.map(columnView),
  }
}

export async function updateBoard(
  scope: BoardScope,
  boardId: string,
  input: z.infer<typeof updateBoardSchema>,
) {
  const existing = await requireWritableBoard(scope, boardId)

  if (existing.revision !== input.expected_revision) throw changedBoardResource()
  if (input.archived) {
    if (existing.isDefault) {
      throw new AppError(
        400,
        'board_default_protected',
        'The default team board cannot be archived',
      )
    }
    const runningCard = await workspaceBoard().findOne(
      { boardId, teamId: scope.teamId, archivedAt: { $eq: null }, currentRun: { $exists: true } },
      { projection: { _id: 1 } },
    )

    if (runningCard) {
      throw new AppError(
        409,
        'board_card_running',
        'Stop all running Bots on this board before archiving it',
      )
    }
  }
  if (input.default_project_id) {
    await requireProject(scope, input.default_project_id)
  }
  const now = new Date()
  const updates: Partial<Board> = { updatedAt: now }

  if (input.name !== undefined) updates.name = input.name
  if (input.key_prefix !== undefined) updates.keyPrefix = input.key_prefix
  if (input.description !== undefined) updates.description = input.description
  if (input.default_project_id !== undefined) updates.defaultProjectId = input.default_project_id
  if (input.starred !== undefined) updates.starred = input.starred
  if (input.archived !== undefined) updates.archivedAt = input.archived ? now : null

  const saved = await workspaceBoards().findOneAndUpdate(
    {
      _id: boardId,
      teamId: scope.teamId,
      revision: input.expected_revision,
      ...(existing.visibility === 'private' ? { ownerId: scope.ownerId } : {}),
    },
    { $set: updates, $inc: { revision: 1 } },
    { returnDocument: 'after' },
  )

  if (!saved) throw changedBoardResource()

  if (input.archived) {
    // Ensure queued/waiting cards on an archived board are never dispatched by the scheduler.
    await workspaceBoard().updateMany(
      { boardId, teamId: scope.teamId, archivedAt: { $eq: null } },
      {
        $set: { archivedAt: now, startRequested: false, runState: 'idle', updatedAt: now },
        $inc: { revision: 1 },
      },
    )
  }
  emitBoardChange(saved)

  return boardView(saved)
}

export {
  workspaceBoards,
  workspaceBoardColumns,
  workspaceBoard,
  workspaceBoardComments,
  setupWorkspaceBoardIndexes,
  changedBoardResource,
  emitBoardChange,
  emitBoardChangeById,
  accessibleBoardFilter,
  recordBoardActivity,
} from './workspace-board-data'
export {
  deriveKeyPrefix,
  boardView,
  columnView,
  cardView,
  commentView,
} from './workspace-board-views'
export {
  ensureDefaultBoard,
  requireBoard,
  requireWritableBoard,
  resolveUserDisplayName,
  getBoardBot,
  listBoardResources,
} from './workspace-board-access'
export {
  listBoardColumns,
  createBoardColumn,
  updateBoardColumn,
  reorderBoardColumns,
  deleteBoardColumn,
} from './workspace-board-columns'
