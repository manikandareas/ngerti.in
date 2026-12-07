import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb } from '@/lib/db'

import {
  addBoardComment,
  createBoard,
  createBoardCard,
  createBoardColumn,
  deleteBoardCard,
  deleteBoardColumn,
  getBoardCardDetail,
  getBoardDetail,
  listBoards,
  moveBoardCard,
  reorderBoardColumns,
  setupWorkspaceBoardIndexes,
  updateBoard,
  updateBoardCard,
  updateBoardColumn,
  workspaceBoard,
  workspaceBoardColumns,
  workspaceBoardComments,
  workspaceBoards,
} from './workspace-board'

const teamId = `board-test-${randomUUID()}`
const ownerA = { teamId, ownerId: `user-a-${randomUUID()}` }
const ownerB = { teamId, ownerId: `user-b-${randomUUID()}` }

describe.skipIf(!process.env.TEST_MONGODB_URI && !process.env.MONGODB_URI)(
  'Multi-Board Kanban persistence, isolation, columns, cards, and comments',
  () => {
    beforeAll(async () => {
      await connectDb()
      await setupWorkspaceBoardIndexes()
    })

    afterAll(async () => {
      await Promise.all([
        workspaceBoards().deleteMany({ teamId }),
        workspaceBoardColumns().deleteMany({ teamId }),
        workspaceBoard().deleteMany({ teamId }),
        workspaceBoardComments().deleteMany({ teamId }),
      ])
      await closeDb()
    })

    test('seeds default Team board and isolates Private boards between members', async () => {
      const listA = await listBoards(ownerA)
      expect(listA.boards).toHaveLength(1)
      const [defaultBoard] = listA.boards
      expect(defaultBoard?.visibility).toBe('team')
      expect(defaultBoard?.name).toBe('General')

      const privateA = await createBoard(ownerA, {
        name: 'My Private Backlog',
        visibility: 'private',
        template: 'simple',
      })
      expect(privateA.board.visibility).toBe('private')
      expect(privateA.columns).toHaveLength(3)

      const listAAfter = await listBoards(ownerA)
      expect(listAAfter.boards.map((b) => b.id)).toContain(privateA.board.id)

      const listB = await listBoards(ownerB)
      expect(listB.boards.map((b) => b.id)).toContain(defaultBoard!.id)
      expect(listB.boards.map((b) => b.id)).not.toContain(privateA.board.id)

      await expect(getBoardDetail(ownerB, privateA.board.id)).rejects.toMatchObject({
        status: 404,
      })
    })

    test('supports dynamic column CRUD, reorder, and atomic card migration on column delete', async () => {
      const { board } = await createBoard(ownerA, {
        name: 'Engineering',
        visibility: 'team',
        key_prefix: 'ENG',
        template: 'simple',
      })
      const detail = await getBoardDetail(ownerA, board.id)
      expect(detail.columns.map((c) => c.name)).toEqual(['Todo', 'In Progress', 'Done'])
      const [todoCol, progressCol, doneCol] = detail.columns
      expect(todoCol && progressCol && doneCol).toBeTruthy()

      const qaCol = await createBoardColumn(ownerA, board.id, {
        name: 'QA Staging',
        category: 'review',
        auto_start: false,
      })
      const renamedQa = await updateBoardColumn(ownerA, board.id, qaCol.id, {
        expected_revision: qaCol.revision,
        name: 'QA Verified',
        auto_start: true,
      })
      expect(renamedQa.name).toBe('QA Verified')
      expect(renamedQa.auto_start).toBe(true)

      const reordered = await reorderBoardColumns(ownerA, board.id, [
        todoCol!.id,
        qaCol.id,
        progressCol!.id,
        doneCol!.id,
      ])
      expect(reordered.map((c) => c.id)).toEqual([
        todoCol!.id,
        qaCol.id,
        progressCol!.id,
        doneCol!.id,
      ])

      const card = await createBoardCard(ownerA, board.id, {
        column_id: qaCol.id,
        title: 'Verify webhook retries',
        instruction: 'Check exponential backoff behavior.',
        priority: 'high',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [],
        required_artifact_name: null,
      })
      expect(card.key).toBe('ENG-1')
      // Lazy Task creation: no Task conversation created until execution starts.
      expect(card.work_session_id).toBeNull()
      expect(card.run_state).toBe('idle')

      // Deleting a non-empty column without target fails.
      await expect(deleteBoardColumn(ownerA, board.id, qaCol.id)).rejects.toMatchObject({
        status: 400,
      })

      // Deleting with destination migrates the card atomically.
      await deleteBoardColumn(ownerA, board.id, qaCol.id, doneCol!.id)
      const afterDetail = await getBoardCardDetail(ownerB, board.id, card.id)
      expect(afterDetail.card.column_id).toBe(doneCol!.id)
      expect(afterDetail.card.is_done).toBe(true)
    })

    test('supports card updates, move, comments, and board settings updates', async () => {
      const { board, columns } = await createBoard(ownerA, {
        name: 'Product Ops',
        visibility: 'team',
        key_prefix: 'OPS',
        template: 'standard',
      })
      const updatedBoard = await updateBoard(ownerA, board.id, {
        expected_revision: board.revision,
        name: 'Product Operations',
        starred: true,
      })
      expect(updatedBoard.name).toBe('Product Operations')
      expect(updatedBoard.starred).toBe(true)

      const [firstCol, secondCol] = columns
      const card = await createBoardCard(ownerA, board.id, {
        column_id: firstCol!.id,
        title: 'Audit billing exports',
        instruction: '',
        priority: 'medium',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [],
        required_artifact_name: 'audit.md',
      })

      const edited = await updateBoardCard(ownerB, board.id, card.id, {
        expected_revision: card.revision,
        title: 'Audit billing CSV exports',
        priority: 'urgent',
      })
      expect(edited.title).toBe('Audit billing CSV exports')
      expect(edited.priority).toBe('urgent')

      const moved = await moveBoardCard(ownerB, board.id, card.id, {
        expected_revision: edited.revision,
        column_id: secondCol!.id,
        order: 500,
      })
      expect(moved.column_id).toBe(secondCol!.id)
      expect(moved.order).toBe(500)

      const { comment, mentionedBotIds } = await addBoardComment(ownerB, board.id, card.id, {
        body: 'Looks good — @DevBot please check rounding.',
        mentions: [{ type: 'bot', id: 'bot-1', label: 'DevBot' }],
      })
      expect(comment.body).toContain('@DevBot')
      expect(mentionedBotIds).toEqual(['bot-1'])

      const full = await getBoardCardDetail(ownerA, board.id, card.id)
      expect(full.comments.some((c) => c.kind === 'comment' && c.id === comment.id)).toBe(true)
      expect(full.comments.some((c) => c.kind === 'activity')).toBe(true)

      const dependent = await createBoardCard(ownerA, board.id, {
        title: 'Publish audit summary',
        instruction: '',
        priority: 'none',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [card.id],
        required_artifact_name: null,
      })
      expect(dependent.dependency_ids).toEqual([card.id])

      await deleteBoardCard(ownerA, board.id, card.id)
      await expect(getBoardCardDetail(ownerA, board.id, card.id)).rejects.toMatchObject({
        status: 404,
      })
      // Deleting a prerequisite unlinks it so the dependent can still start.
      const unlinked = await getBoardCardDetail(ownerA, board.id, dependent.id)
      expect(unlinked.card.dependency_ids).toEqual([])
    })
  },
)
