import { z } from 'zod'

export const boardCardId = z.string().uuid()
const botId = z.string().trim().min(1).max(128)
const artifactName = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .refine((name) => name !== '.' && name !== '..' && !/[\\/\r\n\0]/.test(name))

export const newBoardCard = z.strictObject({
  id: boardCardId,
  title: z.string().trim().min(1).max(120),
  instruction: z.string().trim().min(1).max(12_000),
  assignee_agent_id: botId,
  reviewer_agent_id: botId.nullable().default(null),
  dependency_ids: z.array(boardCardId).max(20).default([]),
  required_artifact_name: artifactName.nullable().default(null),
})

export const boardCommand = z.strictObject({ expected_revision: z.number().int().positive() })
export const boardResume = boardCommand.extend({
  information: z.string().trim().max(8000).default(''),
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

export type BoardScope = { teamId: string; ownerId: string }
export type BoardStage = 'work' | 'review'
export type BoardState = 'ready' | 'waiting' | 'running' | 'review' | 'blocked' | 'done'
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

export type BoardCard = BoardScope &
  Omit<z.infer<typeof newBoardCard>, 'id'> & {
    _id: string
    assigneeName: string
    reviewerName: string | null
    workSessionId: string
    reviewSessionId: string | null
    workStarted?: boolean
    reviewStarted?: boolean
    revision: number
    state: BoardState
    stage: BoardStage
    startRequested: boolean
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
    createdAt: Date
    updatedAt: Date
  }
