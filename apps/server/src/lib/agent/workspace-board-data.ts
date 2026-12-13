import { randomUUID } from 'node:crypto'
import { MongoServerError } from 'mongodb'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { publishBoardChange } from './conversation-changes'
import type {
  Board,
  BoardCard,
  BoardColumn,
  BoardComment,
  BoardScope,
} from './workspace-board-contracts'
import type { Filter } from 'mongodb'

export const workspaceBoards = () => db().collection<Board>('agent_workspace_boards')
export const workspaceBoardColumns = () =>
  db().collection<BoardColumn>('agent_workspace_board_columns')
export const workspaceBoard = () => db().collection<BoardCard>('agent_workspace_board')
export const workspaceBoardComments = () =>
  db().collection<BoardComment>('agent_workspace_board_comments')

async function createIndexSafely(create: () => Promise<unknown>, label: string) {
  try {
    await create()
  } catch (error) {
    if (error instanceof MongoServerError && (error.code === 85 || error.code === 86)) {
      logEvent('warn', 'backend.mongodb.index_conflict_ignored', {
        label,
        message: error.message,
      })

      return
    }
    throw error
  }
}

export function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000
}

export async function setupWorkspaceBoardIndexes() {
  const indexes: [string, () => Promise<unknown>][] = [
    [
      'boards.team_archived_updated',
      () => workspaceBoards().createIndex({ teamId: 1, archivedAt: 1, updatedAt: -1 }),
    ],
    [
      'boards.team_visibility_owner',
      () => workspaceBoards().createIndex({ teamId: 1, visibility: 1, ownerId: 1 }),
    ],
    [
      'boards.team_default_unique',
      () =>
        workspaceBoards().createIndex(
          { teamId: 1, isDefault: 1 },
          {
            unique: true,
            partialFilterExpression: { isDefault: true, archivedAt: null },
          },
        ),
    ],
    [
      'board_columns.board_order',
      () => workspaceBoardColumns().createIndex({ boardId: 1, order: 1, _id: 1 }),
    ],
    [
      'board_cards.board_archived_column_order',
      () => workspaceBoard().createIndex({ boardId: 1, archivedAt: 1, columnId: 1, order: 1 }),
    ],
    [
      'board_cards.board_archived_order',
      () => workspaceBoard().createIndex({ boardId: 1, archivedAt: 1, order: 1 }),
    ],
    [
      'board_cards.board_dependencies',
      () => workspaceBoard().createIndex({ boardId: 1, dependency_ids: 1 }),
    ],
    [
      'board_cards.team_board_key',
      () => workspaceBoard().createIndex({ teamId: 1, boardId: 1, key: 1 }),
    ],
    [
      'board_cards.queue_partial',
      () =>
        workspaceBoard().createIndex(
          { startRequested: 1, updatedAt: 1, _id: 1 },
          { partialFilterExpression: { startRequested: true } },
        ),
    ],
    [
      'board_cards.current_run_started_partial',
      () =>
        workspaceBoard().createIndex(
          { 'currentRun.startedAt': 1 },
          { partialFilterExpression: { 'currentRun.startedAt': { $exists: true } } },
        ),
    ],
    [
      'board_cards.current_run_stream',
      () => workspaceBoard().createIndex({ 'currentRun.streamId': 1 }, { sparse: true }),
    ],
    [
      'board_comments.card_created',
      () => workspaceBoardComments().createIndex({ cardId: 1, createdAt: 1 }),
    ],
  ]

  for (const [label, create] of indexes) {
    await createIndexSafely(create, `workspace-board.${label}`)
  }
}

export function changedBoardResource(
  message = 'The board resource changed or cannot perform this action. Reload and try again.',
) {
  return new AppError(409, 'board_card_changed', message)
}

export function emitBoardChange(
  board: Pick<Board, '_id' | 'teamId' | 'visibility' | 'ownerId'>,
  cardId?: string,
) {
  publishBoardChange({
    boardChanged: true,
    teamId: board.teamId,
    boardId: board._id,
    ...(cardId ? { cardId } : {}),
    ...(board.visibility === 'private' ? { ownerId: board.ownerId } : {}),
  })
}

export function emitBoardChangeById(boardId: string, cardId?: string) {
  void workspaceBoards()
    .findOne({ _id: boardId }, { projection: { _id: 1, teamId: 1, visibility: 1, ownerId: 1 } })
    .then((board) => {
      if (board) emitBoardChange(board, cardId)
    })
    .catch(() => undefined)
}

export function accessibleBoardFilter(scope: BoardScope): Filter<Board> {
  return {
    teamId: scope.teamId,
    archivedAt: { $eq: null },
    $or: [{ visibility: 'team' }, { visibility: 'private', ownerId: scope.ownerId }],
  }
}

export async function recordBoardActivity(args: {
  boardId: string
  cardId: string
  teamId: string
  authorType: 'user' | 'bot' | 'system'
  authorId: string
  authorName: string
  body: string
}) {
  const now = new Date()

  await workspaceBoardComments().insertOne({
    _id: randomUUID(),
    boardId: args.boardId,
    cardId: args.cardId,
    teamId: args.teamId,
    kind: 'activity',
    authorType: args.authorType,
    authorId: args.authorId,
    authorName: args.authorName,
    body: args.body,
    createdAt: now,
    updatedAt: now,
  })
}
