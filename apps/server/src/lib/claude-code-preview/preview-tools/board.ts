import { tool } from 'ai'

import { labelField } from '@/lib/agent/tools-skilled/labeling'
import { reportBoardCard } from '@/lib/agent/workspace-board'
import { boardBlock, boardReview, boardSubmission } from '@/lib/agent/workspace-board-contracts'

import type { PreviewToolContext } from '../preview-tool-context'

export function boardTools(ctx: PreviewToolContext) {
  return {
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
