import { z } from 'zod'
import { liveGoalTurn, workspaceGoals } from './workspace-goal-context'
import { withTransaction } from '@/lib/db'
import { recordResponsibility } from './proactive-reports'
import { AppError } from '@/lib/errors'
import { BOT_GOAL_CAP } from './proactive'
import { isProactiveTurn } from './proactive-turn'
import { groupGoalSource } from './workspace-group-goals'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

import { captureGoalInput, changedGoal, goalView } from './workspace-goal-data'
import type { WorkspaceGoal } from './workspace-goal-data'

export async function captureWorkspaceGoal(
  ctx: PreviewToolContext,
  input: z.infer<typeof captureGoalInput>,
) {
  const {
    scope: bot,
    sourceMessageId,
    streamId,
    startedAt,
    human,
    notice,
  } = await liveGoalTurn(ctx)
  const groupSource =
    !human && ctx.userId === bot.ownerId
      ? await groupGoalSource(bot.teamId, bot.sessionId, notice)
      : null
  // The Bot's own proactive check may start a new Goal, never change an existing one.
  const botStarted =
    !human &&
    !groupSource &&
    input.expected_revision === 0 &&
    !input.goal_id &&
    (await isProactiveTurn(bot, streamId))

  if (!human && !groupSource && !botStarted)
    throw new AppError(
      403,
      'goal_requires_user_turn',
      'Capture a Goal from the active user request',
    )
  const scope = groupSource
    ? {
        teamId: bot.teamId,
        sessionId: groupSource.group.sessionId,
        ownerId: groupSource.group.userId,
      }
    : bot
  const messageId = groupSource?.messageId ?? sourceMessageId
  const coordinator = groupSource ? { sessionId: bot.sessionId, ownerId: bot.ownerId } : undefined

  const now = new Date()
  const verification = input.verification
    ? { ...input.verification, attemptsUsed: 0, accepted: [] }
    : undefined
  const fields = {
    title: input.title,
    objective: input.objective,
    progress: '',
    updatedAt: now,
    workState: 'ready' as const,
    report: {
      streamId,
      actorId: ctx.userId,
      startedAt,
      progress: '',
      disposition: 'continue' as const,
      evidenceIds: [],
      wake: { at: now, instruction: input.objective },
      fromCapture: true as const,
    },
  }

  if (input.expected_revision === 0) {
    if (groupSource) {
      const { leadAgentSessionId, agentSessionIds = [] } = groupSource.group
      const selected =
        leadAgentSessionId && agentSessionIds.includes(leadAgentSessionId)
          ? leadAgentSessionId
          : agentSessionIds[0]

      if (selected !== bot.sessionId)
        throw new AppError(403, 'goal_coordinator_required', 'The group lead captures new Goals')
    }
    const goal: WorkspaceGoal = {
      _id: input.goal_id ?? crypto.randomUUID(),
      ...scope,
      ...fields,
      ...(coordinator ? { coordinator } : {}),
      ...(botStarted ? { startedBy: 'bot' as const } : {}),
      state: 'active',
      generation: 1,
      revision: 1,
      sourceMessageIds: [messageId],
      sourceTurnIds: [streamId],
      ...(verification ? { verification } : {}),
      createdAt: now,
    }

    try {
      if (botStarted) {
        await withTransaction(async (session) => {
          const { agentConversations } = await import('./db/shared')
          const bot = await agentConversations().updateOne(
            {
              sessionId: scope.sessionId,
              teamId: scope.teamId,
              userId: scope.ownerId,
              archivedAt: { $exists: false },
              avatar: { $exists: true },
            },
            { $inc: { responsibilityRevision: 1 } },
            { session },
          )

          if (!bot.matchedCount) throw changedGoal()
          const active = await workspaceGoals().countDocuments(
            { ...scope, state: 'active', startedBy: 'bot' },
            { session },
          )

          if (active >= BOT_GOAL_CAP)
            throw new AppError(
              429,
              'proactive_goal_limit',
              `This Bot already runs ${String(BOT_GOAL_CAP)} Goals it started. Finish or stop one first.`,
            )
          await workspaceGoals().insertOne(goal, { session })
          await recordResponsibility(scope, streamId, 'goal', goal._id, goal.title, session)
        })
      } else await workspaceGoals().insertOne(goal)
    } catch (error) {
      if ((error as { code?: unknown }).code !== 11000) throw error
      throw changedGoal()
    }

    return goalView(goal)
  }

  if (!input.goal_id) throw new AppError(400, 'invalid_goal', 'Pass the id of the Goal to correct')
  const match = {
    ...scope,
    _id: input.goal_id,
    revision: input.expected_revision,
    state: 'active' as const,
    ...(coordinator
      ? {
          'coordinator.sessionId': coordinator.sessionId,
          'coordinator.ownerId': coordinator.ownerId,
        }
      : {}),
  }
  const current =
    input.verification === undefined
      ? await workspaceGoals().findOne(match, { projection: { verification: 1 } })
      : undefined
  const reset = current?.verification
    ? { ...current.verification, attemptsUsed: 0, accepted: [] }
    : verification
  const revised = await workspaceGoals().findOneAndUpdate(
    match,
    {
      $set: { ...fields, ...(reset ? { verification: reset } : {}) },
      $inc: { revision: 1, generation: 1 },
      $unset: {
        wake: '',
        inFlight: '',
        evidenceIds: '',
        evidenceCheckpoints: '',
        evidenceRequests: '',
        evidenceReadyAt: '',
        ...(!reset ? { verification: '' } : {}),
      },
      $addToSet: { sourceMessageIds: messageId, sourceTurnIds: streamId },
    },
    { returnDocument: 'after' },
  )

  if (!revised) throw changedGoal()

  return goalView(revised)
}
