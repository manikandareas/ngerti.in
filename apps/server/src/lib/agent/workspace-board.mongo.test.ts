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
  getBoardTrayActivity,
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

    test('enforces VIEWER RBAC, circular prerequisite checks, cross-board keys, and archive/queued guards', async () => {
      const viewer = { teamId, ownerId: `viewer-${randomUUID()}`, teamRole: 'VIEWER' as const }
      const { board: teamBoard, columns: teamCols } = await createBoard(ownerA, {
        name: 'Security Checks',
        visibility: 'team',
        key_prefix: 'SEC',
        template: 'simple',
      })
      const { board: destBoard, columns: destCols } = await createBoard(ownerA, {
        name: 'Destination',
        visibility: 'team',
        key_prefix: 'DST',
        template: 'simple',
      })

      // VIEWER can read Team boards, create Private boards, but cannot mutate Team boards.
      const viewerDetail = await getBoardDetail(viewer, teamBoard.id)
      expect(viewerDetail.board.id).toBe(teamBoard.id)
      await expect(
        createBoard(viewer, { name: 'Viewer Team', visibility: 'team', template: 'empty' }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        createBoardColumn(viewer, teamBoard.id, {
          name: 'Blocked',
          category: 'unstarted',
          auto_start: false,
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        createBoardCard(viewer, teamBoard.id, {
          column_id: teamCols[0]!.id,
          title: 'Unauthorized',
          instruction: '',
          priority: 'none',
          assignee_agent_id: null,
          reviewer_agent_id: null,
          dependency_ids: [],
          required_artifact_name: null,
        }),
      ).rejects.toMatchObject({ status: 403 })

      // Circular prerequisites (A -> B -> A) are rejected.
      const cardA = await createBoardCard(ownerA, teamBoard.id, {
        column_id: teamCols[0]!.id,
        title: 'Card A',
        instruction: 'Do A',
        priority: 'none',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [],
        required_artifact_name: null,
      })
      const cardB = await createBoardCard(ownerA, teamBoard.id, {
        column_id: teamCols[0]!.id,
        title: 'Card B',
        instruction: 'Do B',
        priority: 'none',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [cardA.id],
        required_artifact_name: null,
      })
      await expect(
        updateBoardCard(ownerA, teamBoard.id, cardA.id, {
          expected_revision: cardA.revision,
          dependency_ids: [cardB.id],
        }),
      ).rejects.toMatchObject({ status: 400 })

      // Non-owner cannot tamper with instructions while a card has startRequested=true.
      await workspaceBoard().updateOne(
        { _id: cardA.id },
        { $set: { startRequested: true, runState: 'queued' } },
      )
      await expect(
        updateBoardCard(ownerB, teamBoard.id, cardA.id, {
          expected_revision: cardA.revision,
          instruction: 'Injected instructions',
        }),
      ).rejects.toMatchObject({ status: 403 })
      await workspaceBoard().updateOne(
        { _id: cardA.id },
        { $set: { startRequested: false, runState: 'idle' } },
      )

      // Archiving a prerequisite unlinks dependents.
      await updateBoardCard(ownerA, teamBoard.id, cardA.id, {
        expected_revision: cardA.revision,
        archived: true,
      })
      const cardBAfterArchive = await getBoardCardDetail(ownerA, teamBoard.id, cardB.id)
      expect(cardBAfterArchive.card.dependency_ids).toEqual([])

      // Cross-board move allocates a fresh key under the destination board's prefix.
      const movedAcross = await moveBoardCard(ownerA, teamBoard.id, cardB.id, {
        expected_revision: cardBAfterArchive.card.revision,
        target_board_id: destBoard.id,
        column_id: destCols[0]!.id,
      })
      expect(movedAcross.board_id).toBe(destBoard.id)
      expect(movedAcross.key).toBe('DST-1')

      // Archiving a board also archives its remaining cards so the scheduler skips them.
      await updateBoard(ownerA, destBoard.id, {
        expected_revision: destBoard.revision,
        archived: true,
      })
      const archivedCard = await workspaceBoard().findOne({ _id: cardB.id })
      expect(archivedCard?.archivedAt).toBeTruthy()
      expect(archivedCard?.startRequested).toBe(false)
    })

    test('getBoardTrayActivity surfaces blocked/unknown as attention, active as working, and isolates private boards', async () => {
      const { board: privBoard, columns: privCols } = await createBoard(ownerA, {
        name: 'Tray Private',
        visibility: 'private',
        key_prefix: 'TRV',
        template: 'simple',
      })
      const blockedCard = await createBoardCard(ownerA, privBoard.id, {
        column_id: privCols[0]!.id,
        title: 'Needs credential',
        instruction: '',
        priority: 'high',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [],
        required_artifact_name: null,
      })
      const runningCard = await createBoardCard(ownerA, privBoard.id, {
        column_id: privCols[1]!.id,
        title: 'Executing job',
        instruction: '',
        priority: 'medium',
        assignee_agent_id: null,
        reviewer_agent_id: null,
        dependency_ids: [],
        required_artifact_name: null,
      })
      await workspaceBoard().updateOne(
        { _id: blockedCard.id },
        { $set: { runState: 'blocked', startRequested: false, blocker: 'Missing token' } },
      )
      await workspaceBoard().updateOne(
        { _id: runningCard.id },
        {
          $set: {
            runState: 'running',
            startRequested: true,
            workSessionId: 'tray-sess-1',
            workStarted: true,
            currentRun: { streamId: 's1', sessionId: 'tray-sess-1', startedAt: new Date() },
          },
        },
      )

      const trayA = await getBoardTrayActivity(ownerA)
      expect(trayA.attention.some((c) => c.card_id === blockedCard.id && c.run_status === 'blocked')).toBe(
        true,
      )
      expect(
        trayA.working.some(
          (c) =>
            c.card_id === runningCard.id &&
            c.run_status === 'running' &&
            c.session_id === 'tray-sess-1',
        ),
      ).toBe(true)

      const trayB = await getBoardTrayActivity(ownerB)
      expect(trayB.attention.some((c) => c.card_id === blockedCard.id)).toBe(false)
      expect(trayB.working.some((c) => c.card_id === runningCard.id)).toBe(false)
    })
  },
)
