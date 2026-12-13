import { tool } from 'ai'
import { z } from 'zod'

import { hasChiefRole } from '@/lib/agent/chief-store'
import { getConversationBySessionId } from '@/lib/agent/db'
import { labelField } from '@/lib/agent/tools-skilled/labeling'
import {
  addBoardComment,
  changeBoardCard,
  createBoard,
  createBoardCard,
  createBoardColumn,
  deleteBoardColumn,
  ensureDefaultBoard,
  getBoardCardDetail,
  getBoardDetail,
  listBoards,
  moveBoardCard,
  reorderBoardColumns,
  reportBoardCard,
  updateBoard,
  updateBoardCard,
  updateBoardColumn,
  workspaceBoards,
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
  newBoardColumnSchema,
  newBoardSchema,
  ticketPrioritySchema,
  updateBoardCardSchema,
  updateBoardColumnSchema,
  updateBoardSchema,
} from '@/lib/agent/workspace-board-contracts'
import { accessibleBoardFilter } from '@/lib/agent/workspace-board-store'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import type { PreviewToolContext } from '../preview-tool-context'

async function authorizeBoardTool(ctx: PreviewToolContext, requireChief = false) {
  const conversation = await getConversationBySessionId(ctx.sessionId)
  const membership =
    conversation && !conversation.archivedAt
      ? await getTeamMembership(ctx.userId, ctx.teamId)
      : null

  if (
    !conversation ||
    conversation.archivedAt ||
    conversation.userId !== ctx.userId ||
    conversation.teamId !== ctx.teamId ||
    !membership
  ) {
    throw new AppError(403, 'board_forbidden', 'Board tool requires an authorized team session')
  }
  if (requireChief && !(await hasChiefRole(conversation, ctx))) {
    throw new AppError(
      403,
      'board_chief_required',
      'Only the Chief of Staff can manage board structure and columns',
    )
  }
  const actorId = conversation.parentSessionId ?? conversation.sessionId
  const parent = conversation.parentSessionId
    ? await getConversationBySessionId(conversation.parentSessionId).catch(() => null)
    : null

  return {
    scope: { teamId: ctx.teamId, ownerId: ctx.userId, teamRole: membership.role },
    conversation,
    actor: {
      type: 'bot' as const,
      id: actorId,
      name: parent?.title || conversation.title || 'Bot',
    },
  }
}

async function resolveBoardId(
  scope: { teamId: string; ownerId: string },
  conversation: Awaited<ReturnType<typeof getConversationBySessionId>>,
  explicitBoardId?: string,
) {
  if (explicitBoardId) return explicitBoardId
  const projectId = conversation?.workspace?.projectId

  if (projectId) {
    const matched = await workspaceBoards().findOne({
      ...accessibleBoardFilter(scope),
      defaultProjectId: projectId,
    })

    if (matched) return matched._id
  }
  const fallback = await ensureDefaultBoard(scope)

  return fallback._id
}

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
      inputSchema: newBoardCard
        .omit({ id: true, link_session_id: true })
        .extend({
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
      description:
        'Post a progress update, question, or reply comment on a board ticket.',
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

/** Tier 1: Board & Column Management Tools — Chief of Staff only. */
export function chiefBoardTools(ctx: PreviewToolContext) {
  return {
    board_create_board: tool({
      description: 'Create a new Team or Private Kanban board with initial columns.',
      inputSchema: newBoardSchema.omit({ id: true }).extend({ label: labelField }),
      execute: async ({ label: _label, ...input }) => {
        const { scope } = await authorizeBoardTool(ctx, true)

        return createBoard(scope, input)
      },
    }),
    board_update_board: tool({
      description: 'Rename or update settings (key prefix, default project, archive) on a board.',
      inputSchema: updateBoardSchema.extend({ label: labelField, board_id: boardIdSchema }),
      execute: async ({ label: _label, board_id, ...input }) => {
        const { scope } = await authorizeBoardTool(ctx, true)

        return updateBoard(scope, board_id, input)
      },
    }),
    board_create_column: tool({
      description: 'Add a dynamic column to a board (with semantic category and optional autoStart).',
      inputSchema: newBoardColumnSchema.omit({ id: true }).extend({
        label: labelField,
        board_id: boardIdSchema,
      }),
      execute: async ({ label: _label, board_id, ...input }) => {
        const { scope } = await authorizeBoardTool(ctx, true)

        return createBoardColumn(scope, board_id, input)
      },
    }),
    board_update_column: tool({
      description: 'Edit a column’s name, category, color, order, or autoStart setting.',
      inputSchema: updateBoardColumnSchema.extend({
        label: labelField,
        board_id: boardIdSchema,
        column_id: boardColumnIdSchema,
      }),
      execute: async ({ label: _label, board_id, column_id, ...input }) => {
        const { scope } = await authorizeBoardTool(ctx, true)

        return updateBoardColumn(scope, board_id, column_id, input)
      },
    }),
    board_reorder_columns: tool({
      description: 'Reorder columns on a board by providing their IDs in desired left-to-right order.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        column_ids: z.array(boardColumnIdSchema).min(1).max(50),
      }),
      execute: async ({ board_id, column_ids }) => {
        const { scope } = await authorizeBoardTool(ctx, true)

        return { columns: await reorderBoardColumns(scope, board_id, column_ids) }
      },
    }),
    board_delete_column: tool({
      description:
        'Delete a column from a board. Provide target_column_id to migrate existing tickets if the column is non-empty.',
      inputSchema: z.object({
        label: labelField,
        board_id: boardIdSchema,
        column_id: boardColumnIdSchema,
        target_column_id: boardColumnIdSchema.optional(),
      }),
      execute: async ({ board_id, column_id, target_column_id }) => {
        const { scope } = await authorizeBoardTool(ctx, true)

        return deleteBoardColumn(scope, board_id, column_id, target_column_id)
      },
    }),
  }
}

export { columnCategorySchema, ticketPrioritySchema }
