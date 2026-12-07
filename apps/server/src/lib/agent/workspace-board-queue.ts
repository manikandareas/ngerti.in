import type { BoardCard } from './workspace-board-contracts'

export const BOARD_QUEUE_PAGE_SIZE = 32
export type BoardQueueCursor = Pick<BoardCard, '_id' | 'updatedAt'>
export type BoardQueueScan = { after?: BoardQueueCursor }

export function boardQueuePipeline(collectionName: string, after?: BoardQueueCursor) {
  return [
    {
      $match: {
        startRequested: true,
        runState: { $in: ['waiting_deps', 'queued'] },
        archivedAt: { $eq: null },
        currentRun: { $exists: false },
        ...(after
          ? {
              $or: [
                { updatedAt: { $gt: after.updatedAt } },
                { updatedAt: after.updatedAt, _id: { $gt: after._id } },
              ],
            }
          : {}),
      },
    },
    { $sort: { updatedAt: 1, _id: 1 } },
    {
      $lookup: {
        from: collectionName,
        localField: 'dependency_ids',
        foreignField: '_id',
        as: 'prerequisites',
      },
    },
    { $match: { prerequisites: { $not: { $elemMatch: { isDone: { $ne: true } } } } } },
    { $limit: BOARD_QUEUE_PAGE_SIZE },
    { $unset: 'prerequisites' },
  ]
}

export async function visitBoardQueuePage<T extends BoardQueueCursor>(
  cards: T[],
  scan: BoardQueueScan,
  atCapacity: () => boolean,
  dispatch: (card: T) => Promise<unknown>,
) {
  for (const card of cards) {
    if (atCapacity()) return
    // Move past eligible cards whose session is busy without changing their timestamps.
    scan.after = { _id: card._id, updatedAt: card.updatedAt }
    await dispatch(card)
  }
  if (cards.length < BOARD_QUEUE_PAGE_SIZE) delete scan.after
}
