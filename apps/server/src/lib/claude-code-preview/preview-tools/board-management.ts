import { tool } from 'ai'
import { z } from 'zod'
import { labelField } from '@/lib/agent/tools-skilled/labeling'
import {
  createBoard,
  createBoardColumn,
  deleteBoardColumn,
  reorderBoardColumns,
  updateBoard,
  updateBoardColumn,
} from '@/lib/agent/workspace-board'
import {
  boardColumnIdSchema,
  boardIdSchema,
  newBoardColumnSchema,
  newBoardSchema,
  updateBoardColumnSchema,
  updateBoardSchema,
} from '@/lib/agent/workspace-board-contracts'
import type { PreviewToolContext } from '../preview-tool-context'

import { authorizeBoardTool } from './board-access'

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
      description:
        'Add a dynamic column to a board (with semantic category and optional autoStart).',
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
      description:
        'Reorder columns on a board by providing their IDs in desired left-to-right order.',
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
