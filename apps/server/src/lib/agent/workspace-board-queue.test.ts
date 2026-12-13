import { expect, test } from 'bun:test'

import { BOARD_QUEUE_PAGE_SIZE, boardQueuePipeline, visitBoardQueuePage } from './workspace-board-queue'

import type { BoardQueueCursor, BoardQueueScan } from './workspace-board-queue'

test('a full page of busy cards does not starve the rest of the Board', async () => {
  const updatedAt = new Date('2026-01-01T00:00:00.000Z')
  const cards = Array.from({ length: 70 }, (_, i) => ({
    _id: `card-${String(i).padStart(3, '0')}`,
    updatedAt,
  }))
  const scan: BoardQueueScan = {}
  const attempts: string[] = []
  const dispatch = async (card: BoardQueueCursor) => { attempts.push(card._id) }
  const firstPage = cards.slice(0, BOARD_QUEUE_PAGE_SIZE)

  await visitBoardQueuePage(firstPage, scan, () => false, dispatch)
  expect(scan.after).toEqual(cards[31])
  const now = new Date('2026-01-01T00:05:00.000Z')
  const pipeline = boardQueuePipeline('agent_workspace_board', scan.after, now)

  expect(pipeline[0]).toEqual({ $match: {
    startRequested: true,
    runState: { $in: ['waiting_deps', 'queued'] },
    archivedAt: { $eq: null },
    currentRun: { $exists: false },
    $and: [
      {
        $or: [
          { nextAttemptAt: { $exists: false } },
          { nextAttemptAt: null },
          { nextAttemptAt: { $lte: now } },
        ],
      },
      {
        $or: [{ updatedAt: { $gt: updatedAt } }, { updatedAt, _id: { $gt: 'card-031' } }],
      },
    ],
  } })
  expect(pipeline[1]).toEqual({ $sort: { updatedAt: 1, _id: 1 } })
  expect(pipeline[3]).toEqual({ $match: { prerequisites: { $not: { $elemMatch: { isDone: { $ne: true } } } } } })
  expect(pipeline[4]).toEqual({ $limit: 32 })
  await visitBoardQueuePage(cards.slice(32, 64), scan, () => false, dispatch)
  expect(scan.after).toEqual(cards[63])
  await visitBoardQueuePage(cards.slice(64), scan, () => false, dispatch)
  expect(scan.after).toBeUndefined()
  expect(attempts).toEqual(cards.map(({ _id }) => _id))
  expect(boardQueuePipeline('agent_workspace_board', undefined, now)[0]).toEqual({ $match: {
    startRequested: true,
    runState: { $in: ['waiting_deps', 'queued'] },
    archivedAt: { $eq: null },
    currentRun: { $exists: false },
    $and: [
      {
        $or: [
          { nextAttemptAt: { $exists: false } },
          { nextAttemptAt: null },
          { nextAttemptAt: { $lte: now } },
        ],
      },
    ],
  } })
})

test('Board scan retains its last examined card at capacity and wraps only after a fully visited final page', async () => {
  const updatedAt = new Date('2026-01-01T00:00:00.000Z')
  const cards = ['a', 'b', 'c'].map((_id) => ({ _id, updatedAt }))
  const scan: BoardQueueScan = {}
  const visited: string[] = []
  const dispatch = async ({ _id }: BoardQueueCursor) => { visited.push(_id) }

  await visitBoardQueuePage(cards, scan, () => visited.length === 1, dispatch)
  expect(scan.after).toEqual(cards[0])
  expect(visited).toEqual(['a'])
  await visitBoardQueuePage(cards.slice(1), scan, () => false, dispatch)
  expect(visited).toEqual(['a', 'b', 'c'])
  expect(scan.after).toBeUndefined()
})
