import { tool } from 'ai'
import { z } from 'zod'
import { labelField } from '@/lib/agent/tools-skilled/labeling'
import {
  addBoardComment,
  changeBoardCard,
  createBoardCard,
  getBoardCardDetail,
  getBoardDetail,
  listBoards,
  moveBoardCard,
  reportBoardCard,
  updateBoardCard,
} from '@/lib/agent/workspace-board'
import {
  boardBlock,
  boardCardId,
  boardColumnIdSchema,
  boardIdSchema,
  boardReview,
  boardSubmission,
  columnCategorySchema,
  newBoardCard,
  ticketPrioritySchema,
  updateBoardCardSchema,
} from '@/lib/agent/workspace-board-contracts'
import type { PreviewToolContext } from '../preview-tool-context'

import { authorizeBoardTool, resolveBoardId } from './board-access'

export function boardTools(ctx: PreviewToolContext) {
  return {
    // ---- Tier 2: Ticket & Comment Tools (Bots, Projects, Tasks) ----
    board_list_boards: tool({
      description:
        'List all accessible Team and Private boards in this workspace along with available bots and projects.',
      inputSchema: z.object({ label: labelField }),
      execute: async () => {
        const { scope } = await authorizeBoardTool(ctx)

        return listBoards(scope)
      },
    }),
    board_list_cards: tool({
      description:
        'List columns and tickets on a board. Omit board_id to use the board linked to the current project or the default team board.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema.optional(),
        column_id: boardColumnIdSchema.optional(),
        project_id: z.string().trim().min(1).max(128).optional(),
        assignee_agent_id: z.string().trim().min(1).max(128).optional(),
      }),
      execute: async ({ board_id, column_id, project_id, assignee_agent_id }) => {
        const { scope, conversation } = await authorizeBoardTool(ctx)
        const resolvedId = await resolveBoardId(scope, conversation, board_id)
        const detail = await getBoardDetail(scope, resolvedId)
        const cards = detail.cards.filter((card) => {
          if (column_id && card.column_id !== column_id) return false
          if (project_id && card.project_id !== project_id) return false
          if (assignee_agent_id && card.assignee_agent_id !== assignee_agent_id) return false

          return true
        })

        return { board: detail.board, columns: detail.columns, cards }
      },
    }),
    board_get_card: tool({
      description: 'Read full details, properties, deliverables, and comments for a board ticket.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        card_id: boardCardId,
      }),
      execute: async ({ board_id, card_id }) => {
        const { scope } = await authorizeBoardTool(ctx)

        return getBoardCardDetail(scope, board_id, card_id)
      },
    }),
    board_create_card: tool({
      description:
        'Create a new ticket on a board. Assignee is optional. Set link_current_task=true to attach the current task conversation to this ticket.',
      inputSchema: newBoardCard.omit({ id: true, link_session_id: true }).extend({
        label: labelField,
        board_id: boardIdSchema.optional(),
        link_current_task: z.boolean().default(false),
      }),
      execute: async ({ label: _label, board_id, link_current_task, ...rest }) => {
        const { scope, conversation, actor } = await authorizeBoardTool(ctx)
        const resolvedId = await resolveBoardId(scope, conversation, board_id)
        const projectId =
          rest.project_id === undefined
            ? (conversation.workspace?.projectId ?? undefined)
            : rest.project_id

        return createBoardCard(
          scope,
          resolvedId,
          {
            ...rest,
            project_id: projectId,
            ...(link_current_task && conversation.parentSessionId
              ? { link_session_id: ctx.sessionId }
              : {}),
          },
          actor,
        )
      },
    }),
    board_update_card: tool({
      description:
        'Update a ticket’s title, instruction, priority, project, assignee, reviewer, dependencies, or required artifact.',
      inputSchema: updateBoardCardSchema.omit({ archived: true }).extend({
        label: labelField,
        board_id: boardIdSchema,
        card_id: boardCardId,
      }),
      execute: async ({ label: _label, board_id, card_id, ...rest }) => {
        const { scope, actor } = await authorizeBoardTool(ctx)

        return updateBoardCard(scope, board_id, card_id, rest, actor)
      },
    }),
    board_move_card: tool({
      description:
        'Move a ticket to another column (and optionally another board or position). If the destination column has autoStart enabled and the ticket has an assignee, execution starts automatically.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        card_id: boardCardId,
        expected_revision: z.number().int().positive(),
        column_id: boardColumnIdSchema,
        order: z.number().finite().optional(),
        target_board_id: boardIdSchema.optional(),
      }),
      execute: async ({ label: _label, board_id, card_id, ...rest }) => {
        const { scope, actor } = await authorizeBoardTool(ctx)

        return moveBoardCard(scope, board_id, card_id, rest, actor)
      },
    }),
    board_comment_card: tool({
      description: 'Post a progress update, question, or reply comment on a board ticket.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        card_id: boardCardId,
        body: z.string().trim().min(1).max(8000),
      }),
      execute: async ({ board_id, card_id, body }) => {
        const { scope, actor } = await authorizeBoardTool(ctx)
        const { comment } = await addBoardComment(
          scope,
          board_id,
          card_id,
          { body, mentions: [] },
          actor,
        )

        return { comment }
      },
    }),
    board_start_card: tool({
      description: 'Start executing a board ticket (requires an assigned Bot).',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        card_id: boardCardId,
        expected_revision: z.number().int().positive(),
      }),
      execute: async ({ board_id, card_id, expected_revision }) => {
        const { scope, actor } = await authorizeBoardTool(ctx)

        return changeBoardCard(scope, board_id, card_id, expected_revision, 'start', '', actor)
      },
    }),
    board_stop_card: tool({
      description: 'Stop an active or queued board ticket run.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        card_id: boardCardId,
        expected_revision: z.number().int().positive(),
      }),
      execute: async ({ board_id, card_id, expected_revision }) => {
        const { scope, actor } = await authorizeBoardTool(ctx)

        return changeBoardCard(scope, board_id, card_id, expected_revision, 'stop', '', actor)
      },
    }),

    // ---- Tier 3: Active Card Run Settlement (guarded by currentRun) ----
    submit_board_card: tool({
      description:
        'Submit the current assigned board card after publishing the required file. Include its download transfer group ID and any other deliverables from this turn.',
      inputSchema: boardSubmission.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => reportBoardCard(ctx, { kind: 'submit', ...input }),
    }),
    block_board_card: tool({
      description:
        'Record a concrete obstacle that needs the card owner’s attention, then finish the turn.',
      inputSchema: boardBlock.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => reportBoardCard(ctx, { kind: 'block', ...input }),
    }),
    review_board_card: tool({
      description:
        'Record the assigned review after inspecting the card’s candidate files and checking them against its instruction.',
      inputSchema: boardReview.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => reportBoardCard(ctx, { kind: 'review', ...input }),
    }),
  }
}

export { columnCategorySchema, ticketPrioritySchema }

export { chiefBoardTools } from './board-management'
