import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import type {
  BoardColumn,
  BoardScope,
  newBoardColumnSchema,
  updateBoardColumnSchema,
} from './workspace-board-contracts'
import type { z } from 'zod'

import {
  workspaceBoardColumns,
  isDuplicateKeyError,
  emitBoardChange,
  changedBoardResource,
  workspaceBoard,
} from './workspace-board-data'
import { requireWritableBoard } from './workspace-board-access'
import { columnView } from './workspace-board-views'

export async function listBoardColumns(boardId: string) {
  return workspaceBoardColumns().find({ boardId }).sort({ order: 1, _id: 1 }).toArray()
}

export async function createBoardColumn(
  scope: BoardScope,
  boardId: string,
  input: z.infer<typeof newBoardColumnSchema>,
) {
  const board = await requireWritableBoard(scope, boardId)
  const existing = await listBoardColumns(boardId)

  if (existing.length >= 50) {
    throw new AppError(400, 'board_column_limit', 'A board can have at most 50 columns')
  }
  const maxOrder = existing.reduce((max, col) => Math.max(max, col.order), 0)
  const now = new Date()
  const column: BoardColumn = {
    _id: input.id ?? randomUUID(),
    boardId,
    teamId: scope.teamId,
    name: input.name,
    category: input.category,
    color: input.color ?? null,
    order: input.order ?? maxOrder + 1000,
    autoStart: input.auto_start,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }

  try {
    await workspaceBoardColumns().insertOne(column)
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(409, 'board_column_exists', 'A column with this ID already exists')
    }
    throw error
  }
  emitBoardChange(board)

  return columnView(column)
}

export async function updateBoardColumn(
  scope: BoardScope,
  boardId: string,
  columnId: string,
  input: z.infer<typeof updateBoardColumnSchema>,
) {
  const board = await requireWritableBoard(scope, boardId)
  const existing = await workspaceBoardColumns().findOne({ _id: columnId, boardId })

  if (!existing) throw new AppError(404, 'board_column_not_found', 'Column not found')
  if (existing.revision !== input.expected_revision) throw changedBoardResource()

  const updates: Partial<BoardColumn> = { updatedAt: new Date() }

  if (input.name !== undefined) updates.name = input.name
  if (input.category !== undefined) updates.category = input.category
  if (input.color !== undefined) updates.color = input.color
  if (input.auto_start !== undefined) updates.autoStart = input.auto_start
  if (input.order !== undefined) updates.order = input.order

  const saved = await workspaceBoardColumns().findOneAndUpdate(
    { _id: columnId, boardId, revision: input.expected_revision },
    { $set: updates, $inc: { revision: 1 } },
    { returnDocument: 'after' },
  )

  if (!saved) throw changedBoardResource()

  if (input.category !== undefined && input.category !== existing.category) {
    const isDone = input.category === 'done'

    await workspaceBoard().updateMany(
      {
        boardId,
        columnId,
        archivedAt: { $eq: null },
        ...(isDone ? { currentRun: { $exists: false } } : {}),
      },
      { $set: { isDone, updatedAt: new Date() }, $inc: { revision: 1 } },
    )
  }

  emitBoardChange(board)

  return columnView(saved)
}

export async function reorderBoardColumns(scope: BoardScope, boardId: string, columnIds: string[]) {
  const board = await requireWritableBoard(scope, boardId)
  const existing = await listBoardColumns(boardId)
  const byId = new Map(existing.map((col) => [col._id, col]))
  const uniqueIds = [...new Set(columnIds)].filter((id) => byId.has(id))
  const missing = existing.filter((col) => !uniqueIds.includes(col._id)).map((col) => col._id)
  const ordered = [...uniqueIds, ...missing]
  const now = new Date()
  const ops = ordered.flatMap((id, idx) => {
    const nextOrder = (idx + 1) * 1000
    const col = byId.get(id)

    if (!col || col.order === nextOrder) return []

    return [
      {
        updateOne: {
          filter: { _id: id, boardId },
          update: { $set: { order: nextOrder, updatedAt: now }, $inc: { revision: 1 } },
        },
      },
    ]
  })

  if (ops.length) {
    await workspaceBoardColumns().bulkWrite(ops)
    emitBoardChange(board)
  }
  const updated = await listBoardColumns(boardId)

  return updated.map(columnView)
}

export async function deleteBoardColumn(
  scope: BoardScope,
  boardId: string,
  columnId: string,
  targetColumnId?: string,
) {
  const board = await requireWritableBoard(scope, boardId)
  const cols = await listBoardColumns(boardId)
  const deleting = cols.find((c) => c._id === columnId)

  if (!deleting) throw new AppError(404, 'board_column_not_found', 'Column not found')
  const remaining = cols.filter((c) => c._id !== columnId)
  const [fallback] = remaining

  if (!fallback) {
    throw new AppError(400, 'board_last_column', 'A board must keep at least one column')
  }

  const cardCount = await workspaceBoard().countDocuments({
    boardId,
    columnId,
    archivedAt: { $eq: null },
  })
  const target = remaining.find((c) => c._id === targetColumnId)

  if (cardCount > 0 && !target) {
    throw new AppError(
      400,
      'board_target_column_required',
      'Choose a destination column for existing cards before deleting this column',
    )
  }
  const destination = target ?? fallback
  const [destLast, movingCards] = await Promise.all([
    workspaceBoard()
      .find({ boardId, columnId: destination._id, archivedAt: { $eq: null } })
      .sort({ order: -1 })
      .limit(1)
      .project<{ order: number }>({ order: 1 })
      .toArray(),
    workspaceBoard()
      .find({ boardId, columnId })
      .sort({ order: 1, createdAt: 1 })
      .project<{ _id: string; currentRun?: unknown }>({ _id: 1, currentRun: 1 })
      .toArray(),
  ])
  const now = new Date()

  if (movingCards.length) {
    const baseOrder = destLast[0]?.order ?? 0

    await workspaceBoard().bulkWrite(
      movingCards.map((card, idx) => ({
        updateOne: {
          filter: { _id: card._id, boardId, columnId },
          update: {
            $set: {
              columnId: destination._id,
              order: baseOrder + (idx + 1) * 1000,
              ...(card.currentRun ? {} : { isDone: destination.category === 'done' }),
              updatedAt: now,
            },
            $inc: { revision: 1 },
          },
        },
      })),
    )
  }

  await workspaceBoardColumns().deleteOne({ _id: columnId, boardId })
  emitBoardChange(board)

  return { deleted: true }
}
