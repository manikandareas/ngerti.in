import { z } from 'zod'
import { workspaceGoals } from './workspace-goal-context'
import { AppError } from '@/lib/errors'
import { checkpointEvidenceIds } from './workspace-goal-checkpoints'
import { goalVerificationInput } from './workspace-goal-evidence'
import type { GoalEvidenceRequest } from './workspace-goal-contributions'
import type { GoalVerification } from './workspace-goal-evidence'
import type { GoalEvidenceCheckpoint } from './workspace-goal-checkpoints'

const goalId = z.string().uuid()
const evidenceId = z.string().regex(/^[0-9a-f]{24}$/)
const continuationInput = z.strictObject({
  at: z.string().datetime({ offset: true }),
  instruction: z.string().trim().min(1).max(100_000),
})

export const reportGoalInput = z.strictObject({
  goal_id: goalId,
  expected_revision: z.number().int().positive(),
  progress: z.string().trim().min(1).max(100_000),
  disposition: z.enum(['continue', 'wait', 'blocked', 'completed']),
  evidence_artifact_ids: z.array(evidenceId).max(100).default([]),
  continuation: continuationInput.nullable().default(null),
})
export const captureGoalInput = z.strictObject({
  goal_id: goalId.optional(),
  expected_revision: z.number().int().nonnegative().default(0),
  title: z.string().trim().min(1).max(1000),
  objective: z.string().trim().min(1).max(100_000),
  verification: goalVerificationInput.nullable().optional(),
})

export const goalControlInput = z.strictObject({
  expected_revision: z.number().int().positive(),
  state: z.enum(['active', 'paused', 'stopped']),
})

export const goalAssignmentInput = z.strictObject({
  expected_revision: z.number().int().positive(),
  coordinator_id: z.string().uuid(),
})

export type GoalScope = { teamId: string; sessionId: string; ownerId: string }
export type GoalReport = {
  streamId: string
  actorId: string
  startedAt: Date
  progress: string
  disposition: z.infer<typeof reportGoalInput>['disposition']
  evidenceIds: string[]
  wake?: { at: Date; instruction: string }
  fromCapture?: true
}
export type WorkspaceGoal = GoalScope & {
  _id: string
  coordinator?: Pick<GoalScope, 'sessionId' | 'ownerId'>
  title: string
  objective: string
  progress: string
  state: 'active' | 'paused' | 'stopped' | 'completed'
  workState?: 'ready' | 'waiting' | 'blocked' | 'completion_pending'
  /** Set when the Bot's proactive check started the Goal instead of a person. */
  startedBy?: 'bot'
  report?: GoalReport
  wake?: { at: Date; instruction: string }
  inFlight?: { streamId: string; startedAt: Date; reportRecorded?: boolean }
  evidenceIds?: string[]
  evidenceCheckpoints?: GoalEvidenceCheckpoint[]
  evidenceRequests?: GoalEvidenceRequest[]
  evidenceReadyAt?: Date
  verification?: GoalVerification
  generation: number
  revision: number
  sourceMessageIds: string[]
  sourceTurnIds: string[]
  createdAt: Date
  updatedAt: Date
}

export async function setupWorkspaceGoalIndexes() {
  await workspaceGoals().createIndex({ teamId: 1, sessionId: 1, ownerId: 1, updatedAt: -1 })
  await workspaceGoals().createIndex({ teamId: 1, ownerId: 1, updatedAt: -1 })
  await workspaceGoals().createIndex({ state: 1, 'wake.at': 1 }, { sparse: true })
  await workspaceGoals().createIndex({ sessionId: 1, 'report.streamId': 1 })
  await workspaceGoals().createIndex({ teamId: 1, 'coordinator.sessionId': 1 }, { sparse: true })
  await workspaceGoals().createIndex(
    { 'evidenceRequests.submission.streamId': 1 },
    { sparse: true },
  )
  await workspaceGoals().createIndex({ evidenceReadyAt: 1 }, { sparse: true })
}

export function goalExecutionScope(goal: WorkspaceGoal): GoalScope {
  return {
    teamId: goal.teamId,
    ...(goal.coordinator ?? { sessionId: goal.sessionId, ownerId: goal.ownerId }),
  }
}

export function goalsRunBy({ teamId, sessionId, ownerId }: GoalScope) {
  return {
    teamId,
    $or: [
      { sessionId, ownerId },
      { 'coordinator.sessionId': sessionId, 'coordinator.ownerId': ownerId },
    ],
  }
}

export function goalView(goal: WorkspaceGoal) {
  return {
    id: goal._id,
    title: goal.title,
    objective: goal.objective,
    progress: goal.progress,
    state: goal.state,
    workState: goal.workState ?? 'ready',
    nextRunAt:
      goal.state === 'active' && !goal.inFlight
        ? ((goal.evidenceReadyAt ?? goal.wake?.at)?.toISOString() ?? null)
        : null,
    revision: goal.revision,
    updatedAt: goal.updatedAt.toISOString(),
    ...(goal.coordinator ? { coordinatorId: goal.coordinator.sessionId } : {}),
    ...(goal.startedBy ? { startedBy: goal.startedBy } : {}),
  }
}

export async function listWorkspaceGoals(scope: GoalScope, forAgent = false) {
  return (await workspaceGoals().find(scope).sort({ updatedAt: -1 }).toArray()).map((goal) => ({
    ...goalView(goal),
    ...(forAgent && goal.verification ? { verification: goal.verification } : {}),
    ...(forAgent && goal.evidenceCheckpoints?.length
      ? { retained_evidence_artifact_ids: checkpointEvidenceIds(goal.evidenceCheckpoints) }
      : {}),
    ...(forAgent && goal.evidenceRequests
      ? {
          contributions: goal.evidenceRequests.map((request) => ({
            bot_id: request.sessionId,
            evidence_artifact_ids: request.submission?.ready ? request.submission.evidenceIds : [],
          })),
        }
      : {}),
  }))
}

/** The viewer's own Goals across a team, newest first, for Home. */
export async function listTeamGoals(teamId: string, ownerId: string, limit = 20) {
  const goals = await workspaceGoals()
    .find({ teamId, ownerId })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray()

  return goals.map((goal) => ({ ...goalView(goal), sessionId: goal.sessionId }))
}

export function changedGoal() {
  return new AppError(409, 'goal_changed', 'The Goal changed. Reload it before trying again.')
}
