import { tool } from 'ai'
import { z } from 'zod'
import { reportAssignment } from './bot-assignments'
import { TASK_STATUSES } from './task-reports'
import { withLabel } from './tools-skilled/labeling'
import type { ThreadActor } from './thread-bridge'

export function createAssignmentReportTool(actor: ThreadActor) {
  const shape = {
    assignmentId: z.string().regex(/^[a-f0-9]{64}$/),
    reportId: z.string().min(1).max(128),
    status: z.enum(TASK_STATUSES),
    summary: z.string().trim().min(1).max(3000),
  }

  return withLabel(
    tool({
      description:
        'Report a material result or blocker for the assignment you received. Use ready for review, done only after verification. Do not include secrets.',
      inputSchema: z.object(shape).strict(),
      execute: (input) => reportAssignment(actor, input),
    }),
    shape,
  )
}
