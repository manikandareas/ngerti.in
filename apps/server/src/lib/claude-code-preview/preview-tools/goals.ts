import { tool } from 'ai'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import {
  markRoutineNoUpdate,
  observeRoutineLoop,
  reportProactive,
} from '@/lib/agent/routine-heartbeat'
import { labelField } from '@/lib/agent/tools-skilled/labeling'
import {
  requestGoalEvidence,
  requestGoalEvidenceInput,
  submitGoalEvidence,
  submitGoalEvidenceInput,
} from '@/lib/agent/workspace-goal-contributions'
import { goalGroupForBot } from '@/lib/agent/workspace-group-goals'
import {
  captureGoalInput,
  captureWorkspaceGoal,
  listWorkspaceGoals,
  reportGoalInput,
  reportWorkspaceGoal,
} from '@/lib/agent/workspace-goals'
import { AppError } from '@/lib/errors'

import type { PreviewToolContext } from '../preview-tool-context'

const goalCaptureDescription =
  'Create or correct a persistent outcome whose ownership and progress need to survive the current execution, or which the user explicitly wants tracked as a Goal. Decide from the full conversation and intended follow-through. Ordinary requests, complex work, file output and peer delegation alone do not require a Goal. Reuse the existing identity for corrections. When the user defines verifiable file requirements, record each required file name and its exact text if specified. Preserve the requested verification attempt limit.'

export function goalTools(ctx: PreviewToolContext) {
  return {
    routine_no_update: tool({
      description:
        'Record that the current Routine check found no change needing attention. Finish with HEARTBEAT_OK. The app keeps questions and published results visible.',
      inputSchema: z.strictObject({ label: labelField }),
      execute: () => markRoutineNoUpdate(ctx),
    }),
    proactive_report: tool({
      description:
        'Only in a proactive check or a continuation of a Goal you started. Submit a short, owner-safe finding with a stable topic. The receipt is private and always has deliver false. The server delivers eligible updates through the Chief of Staff. Never post directly. Finish a check with routine_no_update and HEARTBEAT_OK, or record Goal progress using report_goal.',
      inputSchema: z.strictObject({
        label: labelField,
        priority: z.enum(['urgent', 'normal', 'digest']),
        topic_key: z.string().trim().min(1).max(200),
        source_index: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            'For a check with signals, use the source_index of exactly one signal. Use its topicKey. Submit other findings separately.',
          ),
        summary: z.string().trim().min(1).max(500),
        change: z.enum(['worse', 'resolved', 'new_info']).optional(),
      }),
      execute: ({ label: _label, ...report }) => reportProactive(ctx, report),
    }),
    observe_routine: tool({
      description:
        'Record one measured numeric reading from the current Loop check for self-paced scheduling. Verify the reading from its source before calling.',
      inputSchema: z.strictObject({ label: labelField, value: z.number().finite() }),
      execute: ({ value }) => observeRoutineLoop(ctx, value),
    }),
    list_goals: tool({
      description:
        'Read saved Goals and their revisions. In a Group Chat, pass group_id from the current channel context.',
      inputSchema: z.strictObject({ label: labelField, group_id: z.string().uuid().optional() }),
      execute: async ({ group_id }) => {
        const conversation = await getReadableConversation(ctx.sessionId, ctx.userId, ctx.teamId)

        if (!conversation || conversation.teamId !== ctx.teamId)
          throw new AppError(404, 'not_found', 'Conversation not found')
        if (
          ctx.sharedChannel &&
          (!ctx.activeChannelId || (group_id && group_id !== ctx.activeChannelId))
        )
          throw new AppError(404, 'not_found', 'Group Chat not found')
        const group = ctx.sharedChannel ? ctx.activeChannelId : group_id
        const owner = group
          ? conversation.userId === ctx.userId &&
            (await goalGroupForBot(ctx.teamId, group, ctx.sessionId))
          : conversation

        if (!owner) throw new AppError(404, 'not_found', 'Group Chat not found')
        const goals = await listWorkspaceGoals(
          {
            teamId: ctx.teamId,
            sessionId: owner.sessionId,
            ownerId: owner.userId,
          },
          true,
        )

        return { goals }
      },
    }),
    capture_goal: tool({
      description:
        goalCaptureDescription +
        ' In Group Chat, only the lead Bot captures a new Goal from the current human post. The first attached Bot is the lead when none is selected. Use list_goals with the group ID before capturing or correcting a Group Goal.',
      inputSchema: captureGoalInput.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => captureWorkspaceGoal(ctx, input),
    }),
    report_goal: tool({
      description:
        'Record progress on an active Goal. Continue supplies the next useful step and when to wake. ' +
        'Use wait for an input that can unblock the work and blocked for a concrete obstacle. Neither polls. ' +
        'Report file transfer group IDs when a turn produces progress evidence. Previously verified results are retained and listed by list_goals. Use completed after publishing the actual result or reviewing the requested contributions; the application rechecks the retained evidence at completion. ' +
        'The application verifies evidence after the native turn settles. Finish this turn after deferring a Goal.',
      inputSchema: reportGoalInput.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => reportWorkspaceGoal(ctx, input),
    }),
    request_goal_evidence: tool({
      description:
        'As the Group Goal coordinator, allow one attached Bot to contribute evidence to this Goal. Then use channel_post to ask that Bot for the result in the Group Chat. Keep internal instructions private and use names in the message.',
      inputSchema: requestGoalEvidenceInput.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => requestGoalEvidence(ctx, input),
    }),
    submit_goal_evidence: tool({
      description:
        'As a requested Bot, contribute files you produced in the current Group Chat turn. Call channel_post with those files, then pass its messageId and the file transfer group IDs here. The coordinator reviews the result. This tool cannot complete a Goal.',
      inputSchema: submitGoalEvidenceInput.extend({ label: labelField }),
      execute: ({ label: _label, ...input }) => submitGoalEvidence(ctx, input),
    }),
  }
}
