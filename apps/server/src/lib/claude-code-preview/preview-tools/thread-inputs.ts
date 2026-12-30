import { z } from 'zod'
import { delegatedWorkspaceMode } from '@/lib/agent/projects/delegation-workspace'

const common = {
  originPostIndex: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe(
      'Always supply the requesting owner post index when working from chat, even for one post.',
    ),
  label: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('Short step label in the conversation language.'),
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(3000)
    .describe('Bounded task or result; never include credentials.'),
}
// The thread's model picker: values from its agent's catalog, refused with the choices.
const modelPick = {
  model: z.string().trim().min(1).max(500).optional().describe('Model id, e.g. claude-fable-5-1.'),
  effort: z.string().trim().min(1).max(100).optional().describe('Reasoning effort, e.g. high.'),
  fast: z.string().trim().min(1).max(100).optional().describe('Fast mode, e.g. on or off.'),
}
const runtimeId = z.string().trim().min(1).optional().describe('From list_agent_runtimes.')
const workFields = {
  reviewCriteria: z
    .array(z.string().trim().min(1).max(500))
    .min(1)
    .max(8)
    .optional()
    .describe(
      'Only for explicit supervision or review. List the evidence needed to accept this work. Leave absent for ordinary follow-ups.',
    ),
}

export const review = z
  .object({
    label: common.label,
    action: z.enum(['inspect', 'accept', 'revise', 'block']),
    revision: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    summary: z.string().trim().min(1).max(1500).optional(),
  })
  .strict()
export const lookup = z
  .object({
    label: common.label,
    projectId: z.string().uuid().optional(),
    threadId: z.string().uuid().optional(),
    query: z.string().trim().min(1).max(160).optional(),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict()
export const create = z
  .object({
    ...common,
    useOwnerPost: z
      .boolean()
      .optional()
      .describe(
        'Use only for a self-contained, text-only owner DM request. Pass its index as originPostIndex. Omit for partial work or sensitive content.',
      ),
    title: z.string().trim().min(1).max(160),
    acknowledgement: z
      .string()
      .trim()
      .min(1)
      .max(240)
      .optional()
      .describe(
        'One short public sentence in the requester’s language about what you will do. Shown in the original chat only on acceptance. No private details, links or progress claims.',
      ),
    runtimeId,
    ...workFields,
    projectId: z
      .string()
      .uuid()
      .optional()
      .describe(
        'Explicit registered Project from a link or lookup_work. Required for new Code work from a Bot without a checkout. Never infer a selection from a folder name.',
      ),
    workspaceMode: delegatedWorkspaceMode
      .optional()
      .describe(
        'Project Tasks: inherit the exact checkout (shared work queues), or isolated for a new Git worktree from committed HEAD. Use isolated for independent coding; unsaved parent changes are not copied.',
      ),
    requestId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .optional()
      .describe(
        'Stable key for this delegation. Reuse the same key and prompt when retrying; use a new key for unrelated work.',
      ),
    ...modelPick,
    modelReason: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .optional()
      .describe('Why this model and effort fit the work, in one sentence; shown to the person.'),
  })
  .strict()
  .refine(
    (input) =>
      !input.useOwnerPost ||
      (input.originPostIndex !== undefined &&
        !input.runtimeId &&
        !input.model &&
        !input.projectId &&
        !input.workspaceMode),
    'Using an owner post requires its index and the current runtime, model and workspace.',
  )
export const send = z
  .object({
    ...common,
    ...workFields,
    threadId: z.string().uuid(),
    requestId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .describe('Stable action key. Reuse this key when retrying the same instruction.'),
  })
  .strict()
export const setParent = z
  .object({
    label: common.label,
    threadId: z.string().uuid(),
    parentThreadId: z
      .string()
      .uuid()
      .nullable()
      .describe('Conversation to nest the thread under; null stops nesting it.'),
  })
  .strict()
export const update = z
  .object({
    label: common.label,
    threadId: z.string().uuid(),
    fullAccess: z
      .boolean()
      .optional()
      .describe('true for Full Access, false for Auto Mode. Refused for a thread under a parent.'),
    runtimeId,
    ...modelPick,
  })
  .strict()
export const archive = z
  .object({
    label: common.label,
    threadId: z.string().uuid(),
    archived: z.boolean().default(true).describe('false restores an archived conversation.'),
  })
  .strict()
export const stop = z.object({ label: common.label, threadId: z.string().uuid() }).strict()
export const list = z.object({ label: common.label }).strict()
