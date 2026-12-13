import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { getConversationBySessionId } from './db'
import { recordProactiveSignal } from './proactive-signals'
import {
  requireBoard,
  requireWritableBoard,
  resolveUserDisplayName,
  workspaceBoard,
} from './workspace-board-store'
import type { BoardCard, BoardScope } from './workspace-board-contracts'

export async function findBoardCardWithBoard(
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

export async function findBoardCard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  writable = false,
) {
  return (await findBoardCardWithBoard(scope, boardId, cardId, writable)).card
}

export async function assertNoDependencyCycle(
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

export async function nextColumnOrder(boardId: string, columnId: string): Promise<number> {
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

/**
 * A person (never a Bot, so Bots cannot ping each other in a loop) changed a card
 * assigned to a Bot: the Bot's proactive check hears of it. Fire-and-forget.
 */
export function signalCardChangedByPerson(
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
  })().catch((error: unknown) =>
    logError('agent.proactive.signal_failed', error, { card_id: card._id }),
  )
}

/** A removed prerequisite would otherwise leave its dependents unable to ever start. */
export function unlinkDependents(boardId: string, cardId: string) {
  return workspaceBoard().updateMany(
    { boardId, dependency_ids: cardId },
    { $pull: { dependency_ids: cardId }, $set: { updatedAt: new Date() }, $inc: { revision: 1 } },
  )
}
