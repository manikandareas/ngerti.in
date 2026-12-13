import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { getConversationBySessionId, getReadableConversation } from './db'
import { recordProactiveSignal } from './proactive-signals'
import { requireProject } from './projects/store'
import { activeRunForSession, agentRuns } from './run-admission'
import { requestAgentRunCancellation } from './run-store'
import {
  accessibleBoardFilter,
  boardView,
  cardView,
  changedBoardResource,
  columnView,
  commentView,
  emitBoardChange,
  emitBoardChangeById,
  ensureDefaultBoard,
  getBoardBot,
  listBoardColumns,
  listBoardResources,
  recordBoardActivity,
  requireBoard,
  requireWritableBoard,
  resolveUserDisplayName,
  workspaceBoard,
  workspaceBoardColumns,
  workspaceBoardComments,
  workspaceBoards,
} from './workspace-board-store'

import type {
  BoardCard,
  BoardColumn,
  BoardComment,
  BoardEvidence,
  BoardReport,
  BoardScope,
  moveBoardCardSchema,
  newBoardCard,
  newBoardCommentSchema,
  updateBoardCardSchema,
} from './workspace-board-contracts'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { z } from 'zod'

export {
  createBoard,
  createBoardColumn,
  deleteBoardColumn,
  ensureDefaultBoard,
  getBoardBot,
  listBoards,
  reorderBoardColumns,
  requireBoard,
  setupWorkspaceBoardIndexes,
  updateBoard,
  updateBoardColumn,
  workspaceBoard,
  workspaceBoardColumns,
  workspaceBoardComments,
  workspaceBoards,
} from './workspace-board-store'

async function findBoardCardWithBoard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  writable = false,
) {
  const board = writable
    ? await requireWritableBoard(scope, boardId)
    : await requireBoard(scope, boardId)
  const card = await workspaceBoard().findOne({
    _id: cardId,
    boardId,
    teamId: scope.teamId,
    archivedAt: { $eq: null },
  })

  if (!card) throw new AppError(404, 'board_card_not_found', 'Card not found')

  return { board, card }
}

async function findBoardCard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  writable = false,
) {
  return (await findBoardCardWithBoard(scope, boardId, cardId, writable)).card
}

async function assertNoDependencyCycle(
  teamId: string,
  boardId: string,
  cardId: string,
  dependencyIds: string[],
) {
  if (!dependencyIds.length) return
  if (dependencyIds.includes(cardId)) {
    throw new AppError(400, 'invalid_board_assignment', 'A card cannot depend on itself')
  }
  const rows = await workspaceBoard()
    .find(
      { teamId, boardId, archivedAt: { $eq: null } },
      { projection: { _id: 1, dependency_ids: 1 } },
    )
    .toArray()
  const depsByCard = new Map(rows.map((row) => [row._id, row.dependency_ids ?? []]))
  const visited = new Set<string>()
  const queue = [...dependencyIds]

  while (queue.length) {
    const current = queue.shift()!

    if (current === cardId) {
      throw new AppError(400, 'invalid_board_assignment', 'Circular prerequisites are not allowed')
    }
    if (visited.has(current)) continue
    visited.add(current)
    for (const next of depsByCard.get(current) ?? []) {
      if (!visited.has(next)) queue.push(next)
    }
  }
}

async function nextColumnOrder(boardId: string, columnId: string): Promise<number> {
  const last = await workspaceBoard()
    .find({ boardId, columnId, archivedAt: { $eq: null } })
    .sort({ order: -1 })
    .limit(1)
    .project<{ order: number }>({ order: 1 })
    .toArray()

  return (last[0]?.order ?? 0) + 1000
}

export async function boardPrerequisites(
  card: Pick<BoardCard, 'boardId' | 'teamId' | 'dependency_ids'>,
) {
  const { teamId, boardId, dependency_ids } = card

  if (!dependency_ids.length) return []
  const items = await workspaceBoard()
    .find({ teamId, boardId, _id: { $in: dependency_ids }, archivedAt: { $eq: null } })
    .toArray()

  if (items.length !== dependency_ids.length)
    throw new AppError(404, 'board_dependency_not_found', 'Prerequisite card is unavailable')

  return items
}

export async function getBoardDetail(scope: BoardScope, boardId?: string) {
  const targetBoard = boardId
    ? await requireBoard(scope, boardId)
    : await ensureDefaultBoard(scope)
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

/**
 * A person (never a Bot, so Bots cannot ping each other in a loop) changed a card
 * assigned to a Bot: the Bot's proactive check hears of it. Fire-and-forget.
 */
function signalCardChangedByPerson(
  scope: BoardScope,
  card: Pick<BoardCard, '_id' | 'boardId' | 'title' | 'assignee_agent_id' | 'revision'>,
  actor: { type: 'user' | 'bot'; name: string } | undefined,
  change: string,
  dedupeKey: string,
) {
  const botId = card.assignee_agent_id

  if (actor?.type === 'bot' || !botId) return
  void (async () => {
    const bot = await getConversationBySessionId(botId)

    if (!bot || bot.teamId !== scope.teamId || bot.archivedAt) return
    if (
      !(await requireBoard({ teamId: scope.teamId, ownerId: bot.userId }, card.boardId).catch(
        () => null,
      ))
    )
      return
    const who = actor?.name ?? (await resolveUserDisplayName(scope.ownerId))

    await recordProactiveSignal({
      teamId: scope.teamId,
      ownerId: bot.userId,
      sessionId: botId,
      kind: 'card_changed_by_person',
      severity: 'info',
      topicKey: `card:${card._id}`,
      summary: `${who} ${change} card "${card.title}"`,
      ref: { type: 'card', id: card._id, boardId: card.boardId },
      dedupeKey,
    })
  })().catch((error: unknown) => logError('agent.proactive.signal_failed', error, { card_id: card._id }))
}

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

  if ((card.startRequested || card.currentRun) && card.ownerId !== scope.ownerId && executionSensitiveEdit) {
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
    ((input.assignee_agent_id !== undefined && input.assignee_agent_id !== card.assignee_agent_id) ||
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
      throw new AppError(403, 'board_owner_required', 'Only the execution owner can archive a queued card')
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
  signalCardChangedByPerson(scope, saved, actor, 'edited', `card:${cardId}:${String(saved.revision)}`)

  return cardView(saved)
}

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
    if (card.startRequested && card.ownerId !== scope.ownerId && scope.teamRole !== 'ADMINISTRATOR') {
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
  signalCardChangedByPerson(scope, saved, actor, 'moved', `card:${cardId}:${String(saved.revision)}`)

  return cardView(saved)
}

export async function deleteBoardCard(scope: BoardScope, boardId: string, cardId: string) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId, true)

  if (card.currentRun) {
    throw new AppError(409, 'board_card_running', 'Stop the running Bot before deleting this card')
  }
  if (card.startRequested && card.ownerId !== scope.ownerId && scope.teamRole !== 'ADMINISTRATOR') {
    throw new AppError(403, 'board_owner_required', 'Only the execution owner can delete a queued card')
  }
  await Promise.all([
    workspaceBoard().deleteOne({ _id: cardId, boardId }),
    workspaceBoardComments().deleteMany({ cardId, boardId }),
    unlinkDependents(boardId, cardId),
  ])
  emitBoardChange(board, cardId)

  return { deleted: true }
}

/** A removed prerequisite would otherwise leave its dependents unable to ever start. */
function unlinkDependents(boardId: string, cardId: string) {
  return workspaceBoard().updateMany(
    { boardId, dependency_ids: cardId },
    { $pull: { dependency_ids: cardId }, $set: { updatedAt: new Date() }, $inc: { revision: 1 } },
  )
}

export async function changeBoardCard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  revision: number,
  command: 'start' | 'stop' | 'resume',
  information = '',
  actor?: { type: 'user' | 'bot'; id: string; name: string },
) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId, true)

  if (card.revision !== revision) throw changedBoardResource()

  const activeOwnerId = card.stage === 'review' ? (card.reviewerOwnerId ?? card.ownerId) : card.ownerId

  if (command === 'stop') {
    if (!card.startRequested || card.stopRequested) throw changedBoardResource()
    if (activeOwnerId !== scope.ownerId && scope.teamRole !== 'ADMINISTRATOR') {
      throw new AppError(403, 'board_owner_required', 'Only the execution owner can stop this run')
    }
  } else if (command === 'resume') {
    if (card.runState !== 'blocked' || card.outcomeUnknown) throw changedBoardResource()
    const targetBotId = card.stage === 'review' ? card.reviewer_agent_id : card.assignee_agent_id

    if (!targetBotId) {
      throw new AppError(400, 'board_assignee_required', 'Assign a Bot before resuming this card')
    }
    await getBoardBot(scope, targetBotId)
  } else {
    if (card.startRequested || !['idle', 'blocked', 'unknown'].includes(card.runState)) {
      throw changedBoardResource()
    }
    if (!card.assignee_agent_id) {
      throw new AppError(400, 'board_assignee_required', 'Assign a Bot before starting this card')
    }
    await getBoardBot(scope, card.assignee_agent_id)
  }

  const nextStage = command === 'start' ? 'work' : card.stage
  const prereqs =
    command === 'stop'
      ? []
      : await boardPrerequisites({
          teamId: scope.teamId,
          boardId,
          dependency_ids: card.dependency_ids,
        })
  const waitingDeps = nextStage === 'work' && prereqs.some((item) => !item.isDone)

  const change: Partial<BoardCard> =
    command === 'stop'
      ? card.currentRun
        ? { stopRequested: true, runState: 'cancel_requested' }
        : {
            runState: 'blocked',
            startRequested: false,
            blocker: 'The card was stopped before the turn began.',
          }
      : {
          ...(nextStage === 'review'
            ? { reviewerOwnerId: scope.ownerId }
            : { ownerId: scope.ownerId }),
          stage: nextStage,
          runState: waitingDeps ? 'waiting_deps' : 'queued',
          startRequested: true,
          ...(information ? { resumeContext: information } : {}),
        }

  const saved = await workspaceBoard().findOneAndUpdate(
    { _id: cardId, boardId, revision },
    {
      $set: { ...change, updatedAt: new Date() },
      ...(command === 'stop'
        ? {}
        : { $unset: { blocker: '', outcomeUnknown: '', nextAttemptAt: '' } }),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) throw changedBoardResource()

  if (command === 'stop' && saved.currentRun) {
    const { streamId } = saved.currentRun
    const runOwnerId =
      saved.stage === 'review' ? (saved.reviewerOwnerId ?? saved.ownerId) : saved.ownerId
    const local = agentRuns.get(`${runOwnerId}:${streamId}`)

    if (local && !local.done) local.abortController.abort()
    else
      await requestAgentRunCancellation(runOwnerId, streamId).catch((error: unknown) => {
        logError('agent.board.cancel_failed', error, { stream_id: streamId })
      })
  }

  const actorName = actor?.name ?? (await resolveUserDisplayName(scope.ownerId))

  await recordBoardActivity({
    boardId,
    cardId,
    teamId: scope.teamId,
    authorType: actor?.type ?? 'user',
    authorId: actor?.id ?? scope.ownerId,
    authorName: actorName,
    body:
      command === 'stop'
        ? 'requested stop'
        : command === 'resume'
          ? information
            ? `resumed with additional information`
            : 'resumed execution'
          : waitingDeps
            ? 'queued execution (waiting on prerequisites)'
            : 'started execution',
  })
  emitBoardChange(board, cardId)

  return cardView(saved)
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

async function verifyEvidence(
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

async function findCategoryColumn(boardId: string, category: BoardColumn['category']) {
  return workspaceBoardColumns().findOne({ boardId, category }, { sort: { order: 1, _id: 1 } })
}

export async function settleBoardRun(
  scope: BoardScope & { sessionId: string },
  streamId: string,
  outcome: 'completed' | 'interrupted' | 'unknown',
  attempt = 0,
) {
  const { sessionId, teamId, ownerId } = scope
  const binding = {
    teamId,
    $or: [{ ownerId }, { stage: 'review' as const, reviewerOwnerId: ownerId }],
    'currentRun.sessionId': sessionId,
    'currentRun.streamId': streamId,
  }
  const card = await workspaceBoard().findOne(binding)

  if (!card?.currentRun) return
  const report = card.report

  let changes: Partial<BoardCard> = { runState: 'blocked', startRequested: false }
  let activityText: string
  let clearFeedback = false

  if (outcome === 'unknown') {
    changes.runState = 'unknown'
    changes.blocker = 'The run outcome needs confirmation before the card can continue.'
    changes.outcomeUnknown = true
    activityText = 'ended with unknown outcome — requires confirmation'
  } else if (outcome === 'interrupted' || card.stopRequested) {
    changes.blocker = 'The turn stopped before delivering a confirmed result.'
    activityText = 'stopped before delivering a confirmed result'
  } else if (report?.kind === 'block') {
    changes.blocker = report.blocker
    activityText = `reported blocker: ${report.blocker}`
  } else if (card.stage === 'work' && report?.kind === 'submit') {
    const candidate = await verifyEvidence(
      card,
      sessionId,
      card.currentRun.startedAt,
      report.artifact_ids,
    )

    if (!candidate) {
      changes.blocker = 'The required published result could not be verified.'
      activityText = 'submission failed deliverable verification'
    } else if (card.reviewer_agent_id) {
      const reviewCol = await findCategoryColumn(card.boardId, 'review')
      const movePatch =
        reviewCol && reviewCol._id !== card.columnId
          ? {
              columnId: reviewCol._id,
              order: await nextColumnOrder(card.boardId, reviewCol._id),
              isDone: false,
            }
          : reviewCol
            ? { isDone: false }
            : {}

      changes = {
        ...movePatch,
        runState: 'queued',
        stage: 'review',
        startRequested: true,
        candidate,
        summary: report.summary,
      }
      activityText = reviewCol
        ? `submitted work → moved to ${reviewCol.name} for review`
        : 'submitted work for review'
    } else {
      const doneCol = await findCategoryColumn(card.boardId, 'done')
      const movePatch =
        doneCol && doneCol._id !== card.columnId
          ? { columnId: doneCol._id, order: await nextColumnOrder(card.boardId, doneCol._id) }
          : {}

      changes = {
        ...movePatch,
        isDone: true,
        runState: 'idle',
        stage: 'work',
        startRequested: false,
        candidate,
        summary: report.summary,
      }
      clearFeedback = true
      activityText = doneCol ? `submitted work → moved to ${doneCol.name}` : 'completed work'
    }
  } else if (card.stage === 'review' && report?.kind === 'review') {
    const { decision, findings } = report
    const review = { decision, findings }

    if (decision === 'request_changes') {
      const startedCol = await findCategoryColumn(card.boardId, 'started')
      const movePatch =
        startedCol && startedCol._id !== card.columnId
          ? {
              columnId: startedCol._id,
              order: await nextColumnOrder(card.boardId, startedCol._id),
              isDone: false,
            }
          : startedCol
            ? { isDone: false }
            : {}

      changes = {
        ...movePatch,
        runState: 'queued',
        stage: 'work',
        startRequested: true,
        review,
        feedback: findings,
      }
      activityText = startedCol
        ? `requested changes → returned to ${startedCol.name}`
        : 'requested changes'
    } else if (await verifyBoardCandidate(card)) {
      const doneCol = await findCategoryColumn(card.boardId, 'done')
      const movePatch =
        doneCol && doneCol._id !== card.columnId
          ? { columnId: doneCol._id, order: await nextColumnOrder(card.boardId, doneCol._id) }
          : {}

      changes = {
        ...movePatch,
        isDone: true,
        runState: 'idle',
        stage: 'work',
        startRequested: false,
        review,
      }
      clearFeedback = true
      activityText = doneCol ? `approved review → moved to ${doneCol.name}` : 'approved review'
    } else {
      changes.stage = 'work'
      changes.blocker = 'The submitted files are no longer available to approve.'
      activityText = 'could not approve — submitted files expired'
    }
  } else {
    changes.blocker =
      card.stage === 'review'
        ? 'The reviewer finished without recording a decision.'
        : 'The worker finished without submitting the required result.'
    activityText = changes.blocker
  }

  const written = await workspaceBoard().updateOne(
    { ...binding, _id: card._id, revision: card.revision },
    {
      $set: { ...changes, updatedAt: new Date() },
      $unset: {
        currentRun: '',
        report: '',
        stopRequested: '',
        resumeContext: '',
        nextAttemptAt: '',
        ...(clearFeedback ? { feedback: '' } : {}),
        ...(changes.blocker ? {} : { blocker: '' }),
      },
      $inc: { revision: 1 },
    },
  )

  if (!written.modifiedCount) {
    // A concurrent write bumped the revision: re-read and settle again (bounded retries).
    if (outcome !== 'unknown' && attempt < 5) {
      await settleBoardRun(scope, streamId, outcome, attempt + 1)
    }

    return
  }

  const actorName =
    card.stage === 'review'
      ? (card.reviewerName ?? 'Reviewer')
      : (card.assigneeName ?? 'Bot')

  await recordBoardActivity({
    boardId: card.boardId,
    cardId: card._id,
    teamId: card.teamId,
    authorType: 'bot',
    authorId:
      card.stage === 'review'
        ? (card.reviewer_agent_id ?? 'reviewer')
        : (card.assignee_agent_id ?? 'worker'),
    authorName: actorName,
    body: activityText,
  })
  emitBoardChangeById(card.boardId, card._id)
}
