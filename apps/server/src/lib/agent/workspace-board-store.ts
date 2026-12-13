import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getNgertiinUserById, getTeamMembers } from '@/lib/identity'
import { logEvent } from '@/lib/observability'

import { publishBoardChange } from './conversation-changes'
import { agentConversations, getConversationBySessionId } from './db'
import { isBot } from './db/read-state'
import { canReplyIn } from './devices/conversation-computer'
import { listProjects, requireProject } from './projects/store'

import type {
  Board,
  BoardCard,
  BoardColumn,
  BoardComment,
  BoardScope,
  ColumnCategory,
  newBoardColumnSchema,
  newBoardSchema,
  updateBoardColumnSchema,
  updateBoardSchema,
} from './workspace-board-contracts'
import type { Filter } from 'mongodb'
import type { z } from 'zod'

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

function isDuplicateKeyError(error: unknown): boolean {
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

export function deriveKeyPrefix(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()

  if (letters.length >= 2) return letters.slice(0, 4)

  return 'BRD'
}

export function boardView(board: Board) {
  return {
    id: board._id,
    team_id: board.teamId,
    owner_id: board.ownerId,
    visibility: board.visibility,
    name: board.name,
    key_prefix: board.keyPrefix,
    description: board.description ?? null,
    default_project_id: board.defaultProjectId ?? null,
    is_default: Boolean(board.isDefault),
    starred: Boolean(board.starred),
    revision: board.revision,
    created_at: board.createdAt.toISOString(),
    updated_at: board.updatedAt.toISOString(),
  }
}

export function columnView(column: BoardColumn) {
  return {
    id: column._id,
    board_id: column.boardId,
    name: column.name,
    category: column.category,
    color: column.color ?? null,
    order: column.order,
    auto_start: column.autoStart,
    revision: column.revision,
  }
}

export function cardView(
  card: BoardCard,
  access?: { canOpenWorkSession?: boolean; canOpenReviewSession?: boolean },
) {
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
          : card.runState === 'blocked'
            ? 'blocked'
            : null

  return {
    id: card._id,
    board_id: card.boardId,
    column_id: card.columnId,
    order: card.order,
    key: card.key,
    number: card.number,
    is_done: card.isDone,
    revision: card.revision,
    title: card.title,
    instruction: card.instruction ?? '',
    priority: card.priority ?? 'none',
    project_id: card.projectId ?? null,
    assignee_agent_id: card.assignee_agent_id,
    assignee_name: card.assigneeName,
    reviewer_agent_id: card.reviewer_agent_id,
    reviewer_name: card.reviewerName,
    run_state: card.runState,
    stage: card.stage,
    dependency_ids: card.dependency_ids,
    start_requested: card.startRequested,
    required_artifact_name: card.required_artifact_name,
    blocker: card.blocker ?? null,
    submission: card.summary ? { summary: card.summary } : null,
    review_feedback: card.feedback ?? null,
    review_decision: card.review ?? null,
    run_status: runStatus,
    claimed_at: card.currentRun?.startedAt.toISOString() ?? null,
    work_session_id: card.workStarted ? card.workSessionId : null,
    review_session_id: card.reviewStarted ? card.reviewSessionId : null,
    can_open_work_session: access?.canOpenWorkSession,
    can_open_review_session: access?.canOpenReviewSession,
    starred: Boolean(card.starred),
    created_by: card.createdBy,
    created_by_name: card.createdByName,
    created_at: card.createdAt.toISOString(),
    updated_at: card.updatedAt.toISOString(),
    artifacts:
      card.candidate?.files.map((file) => ({
        ...file,
        sessionId: card.workSessionId ?? card.candidate?.sessionId ?? '',
      })) ?? [],
  }
}

export function commentView(comment: BoardComment) {
  return {
    id: comment._id,
    board_id: comment.boardId,
    card_id: comment.cardId,
    kind: comment.kind,
    author_type: comment.authorType,
    author_id: comment.authorId,
    author_name: comment.authorName,
    body: comment.body,
    mentions: comment.mentions ?? [],
    created_at: comment.createdAt.toISOString(),
  }
}

function templateColumns(
  template: 'standard' | 'simple' | 'empty',
): { name: string; category: ColumnCategory; autoStart: boolean }[] {
  if (template === 'empty') {
    return [{ name: 'Todo', category: 'unstarted', autoStart: false }]
  }
  if (template === 'simple') {
    return [
      { name: 'Todo', category: 'unstarted', autoStart: false },
      { name: 'In Progress', category: 'started', autoStart: true },
      { name: 'Done', category: 'done', autoStart: false },
    ]
  }

  return [
    { name: 'Todo', category: 'unstarted', autoStart: false },
    { name: 'In Progress', category: 'started', autoStart: true },
    { name: 'In Review', category: 'review', autoStart: false },
    { name: 'Done', category: 'done', autoStart: false },
  ]
}

async function seedBoardColumns(
  boardId: string,
  teamId: string,
  template: 'standard' | 'simple' | 'empty',
) {
  const defs = templateColumns(template)
  const now = new Date()
  const docs: BoardColumn[] = defs.map((def, idx) => ({
    _id: randomUUID(),
    boardId,
    teamId,
    name: def.name,
    category: def.category,
    color: null,
    order: (idx + 1) * 1000,
    autoStart: def.autoStart,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }))

  if (docs.length) await workspaceBoardColumns().insertMany(docs)

  return docs
}

export async function ensureDefaultBoard(scope: BoardScope): Promise<Board> {
  // Prefer an active Team board so private boards never shadow or hijack the team default.
  const existingTeam = await workspaceBoards()
    .find({ teamId: scope.teamId, visibility: 'team', archivedAt: { $eq: null } })
    .sort({ isDefault: -1, createdAt: 1 })
    .limit(1)
    .toArray()

  if (existingTeam[0]) return existingTeam[0]

  const now = new Date()
  const board: Board = {
    _id: randomUUID(),
    teamId: scope.teamId,
    ownerId: scope.ownerId,
    visibility: 'team',
    name: 'General',
    keyPrefix: 'BRD',
    nextSequence: 1,
    description: null,
    defaultProjectId: null,
    isDefault: true,
    starred: false,
    archivedAt: null,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }

  try {
    await workspaceBoards().insertOne(board)
    await seedBoardColumns(board._id, scope.teamId, 'standard')

    return board
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await workspaceBoards()
        .find({ teamId: scope.teamId, visibility: 'team', archivedAt: { $eq: null } })
        .sort({ isDefault: -1, createdAt: 1 })
        .limit(1)
        .toArray()

      if (winner[0]) return winner[0]
    }
    throw error
  }
}

export async function requireBoard(scope: BoardScope, boardId: string): Promise<Board> {
  const board = await workspaceBoards().findOne({
    _id: boardId,
    teamId: scope.teamId,
    archivedAt: { $eq: null },
  })

  if (!board) throw new AppError(404, 'board_not_found', 'Board not found')
  if (board.visibility === 'private' && board.ownerId !== scope.ownerId) {
    throw new AppError(404, 'board_not_found', 'Board not found')
  }

  return board
}

export async function requireWritableBoard(scope: BoardScope, boardId: string): Promise<Board> {
  const board = await requireBoard(scope, boardId)

  if (board.visibility === 'team' && scope.teamRole === 'VIEWER') {
    throw new AppError(403, 'board_read_only', 'Viewers cannot modify Team boards')
  }

  return board
}

export async function resolveUserDisplayName(userId: string): Promise<string> {
  const user = await getNgertiinUserById(userId).catch(() => null)

  return user?.name?.trim() || user?.email?.split('@')[0] || 'Member'
}

export async function getBoardBot(scope: BoardScope, id: string) {
  const bot = await getConversationBySessionId(id)

  if (
    !bot ||
    bot.teamId !== scope.teamId ||
    bot.userId !== scope.ownerId ||
    bot.parentSessionId ||
    bot.archivedAt ||
    !isBot(bot) ||
    !(await canReplyIn(bot, scope.ownerId))
  )
    throw new AppError(404, 'board_bot_not_found', 'Bot is unavailable')

  return bot
}

export async function listBoardResources(scope: BoardScope) {
  const [bots, projects, members] = await Promise.all([
    agentConversations()
      .find(
        {
          teamId: scope.teamId,
          userId: scope.ownerId,
          avatar: { $type: 'string' },
          parentSessionId: { $exists: false },
          kind: { $ne: 'channel' },
          archivedAt: { $exists: false },
        },
        {
          projection: {
            _id: 0,
            sessionId: 1,
            title: 1,
            runtimeLabel: 1,
            avatar: 1,
            avatarBackground: 1,
            agentRuntime: 1,
          },
        },
      )
      .sort({ title: 1 })
      .toArray(),
    listProjects(scope).catch(() => []),
    getTeamMembers(scope.teamId).catch(() => []),
  ])

  return {
    bots: bots.map(({ sessionId, title, runtimeLabel, avatar, avatarBackground, agentRuntime }) => ({
      id: sessionId,
      name: title,
      runtime_label: runtimeLabel ?? null,
      avatar: avatar ?? null,
      avatar_background: avatarBackground ?? null,
      provider: runtimeProvider(agentRuntime),
    })),
    projects: projects
      .filter((project) => !project.archivedAt)
      .map((project) => ({
        id: project.id,
        name: project.name,
        root_path: project.rootPath,
      })),
    members: members.map((member) => ({
      id: member.id,
      name: member.name || member.email.split('@')[0],
      email: member.email,
      role: member.role,
    })),
  }
}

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
      throw new AppError(400, 'board_default_protected', 'The default team board cannot be archived')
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

export async function reorderBoardColumns(
  scope: BoardScope,
  boardId: string,
  columnIds: string[],
) {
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
