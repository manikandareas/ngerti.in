import { z } from 'zod'
import { getConversationBySessionId } from '@/lib/agent/db'
import { workspaceGoals } from './workspace-goal-context'
import { agentRuns } from '@/lib/agent/run-admission'
import { requestAgentRunCancellation } from '@/lib/agent/run-store'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { goalGroupForBot } from './workspace-group-goals'

import {
  goalControlInput,
  goalView,
  changedGoal,
  goalAssignmentInput,
  goalExecutionScope,
} from './workspace-goal-data'
import type { GoalScope, WorkspaceGoal } from './workspace-goal-data'

export async function controlWorkspaceGoal(
  scope: GoalScope,
  id: string,
  input: z.infer<typeof goalControlInput>,
) {
  const match = { ...scope, _id: id, revision: input.expected_revision }
  const goal = await workspaceGoals().findOneAndUpdate(
    { ...match, state: { $in: ['active', 'paused'], $ne: input.state } },
    [
      {
        $set: {
          state: input.state,
          updatedAt: new Date(),
          revision: { $add: ['$revision', 1] },
          generation: { $add: ['$generation', 1] },
          ...(input.state === 'active'
            ? {
                workState: 'ready',
                wake: {
                  at: '$$NOW',
                  instruction: {
                    $ifNull: [
                      '$wake.instruction',
                      'Review the Goal and the last confirmed result before resuming its next step.',
                    ],
                  },
                },
                verification: {
                  $cond: [
                    {
                      $and: [
                        { $ne: [{ $type: '$verification' }, 'missing'] },
                        { $gte: ['$verification.attemptsUsed', '$verification.attempt_limit'] },
                      ],
                    },
                    { $mergeObjects: ['$verification', { attemptsUsed: 0 }] },
                    '$verification',
                  ],
                },
              }
            : {
                wake:
                  input.state === 'stopped'
                    ? '$$REMOVE'
                    : {
                        $cond: [{ $ne: [{ $type: '$inFlight' }, 'missing'] }, '$$REMOVE', '$wake'],
                      },
              }),
        },
      },
      { $unset: ['report', 'inFlight', 'evidenceRequests', 'evidenceReadyAt'] },
    ],
    { returnDocument: 'before' },
  )

  if (!goal) {
    if (input.state !== 'stopped') {
      const unchanged = await workspaceGoals().findOne({ ...match, state: input.state })

      if (unchanged) return goalView(unchanged)
    }
    throw changedGoal()
  }
  await cancelWorkspaceGoalRun(goal)
  const current = await workspaceGoals().findOne({ ...scope, _id: id })

  if (!current) throw changedGoal()

  return goalView(current)
}

export async function assignGroupGoal(
  scope: GoalScope,
  id: string,
  input: z.infer<typeof goalAssignmentInput>,
) {
  const { coordinator_id: sessionId, expected_revision } = input
  const [group, bot] = await Promise.all([
    goalGroupForBot(scope.teamId, scope.sessionId, sessionId),
    getConversationBySessionId(sessionId),
  ])

  if (
    !group ||
    group.userId !== scope.ownerId ||
    !bot ||
    bot.teamId !== scope.teamId ||
    bot.archivedAt ||
    !(await getTeamMembership(bot.userId, scope.teamId))
  )
    throw new AppError(
      403,
      'goal_coordinator_unavailable',
      'Choose an available Bot in this Group Chat',
    )

  const collection = workspaceGoals()
  const match = { ...scope, _id: id, revision: expected_revision, coordinator: { $exists: true } }
  const goal = await collection.findOne({ ...match, state: { $in: ['active', 'paused'] } })

  if (!goal) throw changedGoal()
  if (goal.coordinator?.sessionId === sessionId) return goalView(goal)
  const now = new Date()
  const reassigned = await collection.findOneAndUpdate(
    { ...match, state: goal.state, generation: goal.generation },
    {
      $set: {
        coordinator: { sessionId, ownerId: bot.userId },
        updatedAt: now,
        workState: 'ready',
        ...(goal.state === 'active'
          ? {
              wake: {
                at: now,
                instruction: 'Review the existing Group Goal and continue its work.',
              },
            }
          : {}),
        ...(goal.verification
          ? {
              verification: { ...goal.verification, accepted: [], attemptsUsed: 0 },
            }
          : {}),
      },
      $unset: {
        report: '',
        inFlight: '',
        evidenceIds: '',
        evidenceCheckpoints: '',
        evidenceRequests: '',
        evidenceReadyAt: '',
      },
      $inc: { revision: 1, generation: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!reassigned) throw changedGoal()
  await cancelWorkspaceGoalRun(goal)

  return goalView(reassigned)
}

async function cancelWorkspaceGoalRun(goal: WorkspaceGoal) {
  if (goal.inFlight) {
    const streamId = goal.inFlight.streamId
    const execution = goalExecutionScope(goal)
    const local = agentRuns.get(`${execution.ownerId}:${streamId}`)

    if (local && !local.done) local.abortController.abort()
    else
      await requestAgentRunCancellation(execution.ownerId, streamId).catch((error: unknown) => {
        logError('agent.goal.cancel_failed', error, { session_id: execution.sessionId })
      })
  }
}
