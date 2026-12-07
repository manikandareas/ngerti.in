import { z } from 'zod'

import type { NgertiinTeamRole } from '@/lib/identity/types'

export const boardIdSchema = z.string().uuid()
export const boardColumnIdSchema = z.string().uuid()
export const boardCardId = z.string().uuid()
export const boardCommentIdSchema = z.string().uuid()

const botId = z.string().trim().min(1).max(128)
const projectIdSchema = z.string().trim().min(1).max(128)
const artifactName = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .refine((name) => name !== '.' && name !== '..' && !/[\\/\r\n\0]/.test(name))

export const boardVisibilitySchema = z.enum(['team', 'private'])
export const columnCategorySchema = z.enum([
  'backlog',
  'unstarted',
  'started',
  'review',
  'done',
  'canceled',
])
export const ticketPrioritySchema = z.enum(['none', 'low', 'medium', 'high', 'urgent'])
export const boardRunStateSchema = z.enum([
  'idle',
  'waiting_deps',
  'queued',
  'running',
  'cancel_requested',
  'blocked',
  'unknown',
])

const keyPrefixSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,8}$/, 'Use 2-8 uppercase letters or digits')

export const newBoardSchema = z.strictObject({
  id: boardIdSchema.optional(),
  name: z.string().trim().min(1).max(80),
  visibility: boardVisibilitySchema.default('team'),
  key_prefix: keyPrefixSchema.optional(),
  description: z.string().trim().max(1000).optional(),
  default_project_id: projectIdSchema.nullable().optional(),
  template: z.enum(['standard', 'simple', 'empty']).default('standard'),
})

export const updateBoardSchema = z.strictObject({
  expected_revision: z.number().int().positive(),
  name: z.string().trim().min(1).max(80).optional(),
  key_prefix: keyPrefixSchema.optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  default_project_id: projectIdSchema.nullable().optional(),
  starred: z.boolean().optional(),
  archived: z.boolean().optional(),
})

export const newBoardColumnSchema = z.strictObject({
  id: boardColumnIdSchema.optional(),
  name: z.string().trim().min(1).max(60),
  category: columnCategorySchema.default('unstarted'),
  color: z.string().trim().max(32).nullable().optional(),
  auto_start: z.boolean().default(false),
  order: z.number().finite().optional(),
})

export const updateBoardColumnSchema = z.strictObject({
  expected_revision: z.number().int().positive(),
  name: z.string().trim().min(1).max(60).optional(),
  category: columnCategorySchema.optional(),
  color: z.string().trim().max(32).nullable().optional(),
  auto_start: z.boolean().optional(),
  order: z.number().finite().optional(),
})

export const reorderBoardColumnsSchema = z.strictObject({
  column_ids: z.array(boardColumnIdSchema).min(1).max(50),
})

export const deleteBoardColumnSchema = z.strictObject({
  target_column_id: boardColumnIdSchema.optional(),
})

export const newBoardCard = z.strictObject({
  id: boardCardId.optional(),
  column_id: boardColumnIdSchema.optional(),
  title: z.string().trim().min(1).max(120),
  instruction: z.string().trim().max(12_000).default(''),
  priority: ticketPrioritySchema.default('none'),
  project_id: projectIdSchema.nullable().optional(),
  assignee_agent_id: botId.nullable().default(null),
  reviewer_agent_id: botId.nullable().default(null),
  dependency_ids: z.array(boardCardId).max(20).default([]),
  required_artifact_name: artifactName.nullable().default(null),
  link_session_id: z.string().trim().min(1).max(128).optional(),
})

export const updateBoardCardSchema = z.strictObject({
  expected_revision: z.number().int().positive(),
  title: z.string().trim().min(1).max(120).optional(),
  instruction: z.string().trim().max(12_000).optional(),
  priority: ticketPrioritySchema.optional(),
  project_id: projectIdSchema.nullable().optional(),
  assignee_agent_id: botId.nullable().optional(),
  reviewer_agent_id: botId.nullable().optional(),
  dependency_ids: z.array(boardCardId).max(20).optional(),
  required_artifact_name: artifactName.nullable().optional(),
  starred: z.boolean().optional(),
  archived: z.boolean().optional(),
})

export const moveBoardCardSchema = z.strictObject({
  expected_revision: z.number().int().positive(),
  column_id: boardColumnIdSchema,
  order: z.number().finite().optional(),
  target_board_id: boardIdSchema.optional(),
})

export const boardCommand = z.strictObject({ expected_revision: z.number().int().positive() })
export const boardResume = boardCommand.extend({
  information: z.string().trim().max(8000).default(''),
})

export const boardMentionSchema = z.strictObject({
  type: z.enum(['user', 'bot']),
  id: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(120),
})

export const newBoardCommentSchema = z.strictObject({
  body: z.string().trim().min(1).max(8000),
  mentions: z.array(boardMentionSchema).max(15).default([]),
})

export const boardSubmission = z.strictObject({
  summary: z.string().trim().min(1).max(2000),
  artifact_ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(20),
})
export const boardBlock = z.strictObject({ blocker: z.string().trim().min(1).max(500) })
export const boardReview = z.strictObject({
  decision: z.enum(['approve', 'request_changes']),
  findings: z.string().trim().min(1).max(2000),
})

export type BoardScope = { teamId: string; ownerId: string; teamRole?: NgertiinTeamRole }
export type BoardVisibility = z.infer<typeof boardVisibilitySchema>
export type ColumnCategory = z.infer<typeof columnCategorySchema>
export type TicketPriority = z.infer<typeof ticketPrioritySchema>
export type BoardRunState = z.infer<typeof boardRunStateSchema>
export type BoardStage = 'work' | 'review'
export type BoardReport =
  | ({ kind: 'submit' } & z.infer<typeof boardSubmission>)
  | ({ kind: 'block' } & z.infer<typeof boardBlock>)
  | ({ kind: 'review' } & z.infer<typeof boardReview>)

export type BoardEvidence = {
  sessionId: string
  startedAt: Date
  groupIds: string[]
  files: { groupId: string; fileId: string; name: string }[]
}

export type Board = {
  _id: string
  teamId: string
  ownerId: string
  visibility: BoardVisibility
  name: string
  keyPrefix: string
  nextSequence: number
  description?: string | null
  defaultProjectId?: string | null
  isDefault?: boolean
  starred?: boolean
  archivedAt?: Date | null
  revision: number
  createdAt: Date
  updatedAt: Date
}

export type BoardColumn = {
  _id: string
  boardId: string
  teamId: string
  name: string
  category: ColumnCategory
  color?: string | null
  order: number
  autoStart: boolean
  revision: number
  createdAt: Date
  updatedAt: Date
}

export type BoardCard = {
  _id: string
  boardId: string
  teamId: string
  ownerId: string
  createdBy: string
  createdByName: string
  key: string
  number: number
  columnId: string
  order: number
  isDone: boolean
  title: string
  instruction: string
  priority: TicketPriority
  projectId: string | null
  assignee_agent_id: string | null
  assigneeName: string | null
  reviewer_agent_id: string | null
  reviewerName: string | null
  reviewerOwnerId?: string | null
  dependency_ids: string[]
  required_artifact_name: string | null
  workSessionId: string | null
  reviewSessionId: string | null
  workStarted?: boolean
  reviewStarted?: boolean
  revision: number
  runState: BoardRunState
  stage: BoardStage
  startRequested: boolean
  nextAttemptAt?: Date | null
  currentRun?: { streamId: string; sessionId: string; startedAt: Date }
  stopRequested?: boolean
  outcomeUnknown?: boolean
  report?: BoardReport
  candidate?: BoardEvidence
  summary?: string
  review?: z.infer<typeof boardReview>
  feedback?: string
  blocker?: string
  resumeContext?: string
  starred?: boolean
  archivedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export type BoardComment = {
  _id: string
  boardId: string
  cardId: string
  teamId: string
  kind: 'comment' | 'activity'
  authorType: 'user' | 'bot' | 'system'
  authorId: string
  authorName: string
  body: string
  mentions?: z.infer<typeof boardMentionSchema>[]
  createdAt: Date
  updatedAt: Date
}
