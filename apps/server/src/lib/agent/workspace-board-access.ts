import { randomUUID } from 'node:crypto'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { AppError } from '@/lib/errors'
import { getNgertiinUserById, getTeamMembers } from '@/lib/identity'
import { agentConversations, getConversationBySessionId } from './db'
import { isBot } from './db/read-state'
import { canReplyIn } from './devices/conversation-computer'
import { listProjects } from './projects/store'
import type { Board, BoardColumn, BoardScope, ColumnCategory } from './workspace-board-contracts'

import { workspaceBoardColumns, workspaceBoards, isDuplicateKeyError } from './workspace-board-data'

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

export async function seedBoardColumns(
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
    bots: bots.map(
      ({ sessionId, title, runtimeLabel, avatar, avatarBackground, agentRuntime }) => ({
        id: sessionId,
        name: title,
        runtime_label: runtimeLabel ?? null,
        avatar: avatar ?? null,
        avatar_background: avatarBackground ?? null,
        provider: runtimeProvider(agentRuntime),
      }),
    ),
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
