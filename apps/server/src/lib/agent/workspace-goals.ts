import { z } from 'zod'

import { agentMessages, getConversationBySessionId, getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { activeRunForSession, agentRuns } from '@/lib/agent/run-admission'
import { requestAgentRunCancellation } from '@/lib/agent/run-store'
import { db, withTransaction } from '@/lib/db'
import { recordResponsibility } from './proactive-reports'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { BOT_GOAL_CAP } from './proactive'
import { recordProactiveSignal } from './proactive-signals'
import { isProactiveTurn } from './proactive-turn'
import { contributedEvidence, settleGoalContributions } from './workspace-goal-contributions'
import { checkpointEvidenceIds, currentGoalEvidence, retainGoalEvidence } from './workspace-goal-checkpoints'
import { goalVerificationInput, verifyWorkspaceGoalEvidence } from './workspace-goal-evidence'
import { directGoalSource, goalGroupForBot, groupGoalSource } from './workspace-group-goals'
import type { GoalEvidenceRequest } from './workspace-goal-contributions'
import type { GoalVerification } from './workspace-goal-evidence'
import type { GoalEvidenceCheckpoint } from './workspace-goal-checkpoints'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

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
type GoalReport = {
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

export const workspaceGoals = () => db().collection<WorkspaceGoal>('agent_workspace_goals')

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

function goalView(goal: WorkspaceGoal) {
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

export async function liveGoalTurn(ctx: PreviewToolContext) {
  const conversation = await getReadableConversation(ctx.sessionId, ctx.userId, ctx.teamId)
  const context = conversation?.claudeCodePreviewContext
  const sourceMessageId = context?.activeTurnMessageId
  if (
    !conversation ||
    conversation.teamId !== ctx.teamId ||
    !ctx.turnKey ||
    context?.activeTurnKey !== ctx.turnKey ||
    !sourceMessageId ||
    !(await canReplyIn(conversation, ctx.userId))
  ) {
    throw new AppError(403, 'goal_requires_user_turn', 'Goals require a verified active turn')
  }

  const scope = { teamId: ctx.teamId, sessionId: ctx.sessionId, ownerId: conversation.userId }
  const run = await activeRunForSession(scope.ownerId, scope.sessionId)
  const source = await agentMessages().findOne(
    { sessionId: scope.sessionId, userId: scope.ownerId, messageId: sourceMessageId, role: 'user' },
    { projection: { turnKind: 1, metadata: 1 } },
  )
  if (
    !run ||
    run.streamId !== ctx.streamId ||
    run.streamId !== context.activeTurnStreamId ||
    run.actorUserId !== ctx.userId ||
    !run.startedAt ||
    (!source && context.activeTurnKind !== 'proactive') ||
    source?.turnKind === 'plan-approval'
  ) {
    throw new AppError(403, 'goal_requires_user_turn', 'Goals require a verified active turn')
  }

  const human =
    context.activeTurnOrigin === 'user' &&
    !!source &&
    (!source.metadata || source.metadata.sender?.type === 'user')
  const directSource =
    !human && source && ctx.userId === scope.ownerId
      ? await directGoalSource(scope.teamId, scope.sessionId, scope.ownerId, source.metadata)
      : null
  return {
    scope,
    sourceMessageId: directSource ?? sourceMessageId,
    streamId:
      context.activeTurnKind === 'proactive'
        ? (context.proactiveSourceStreamId ?? run.streamId)
        : run.streamId,
    startedAt: new Date(run.startedAt),
    human: human || directSource !== null,
    notice: source?.metadata,
  }
}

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

export async function reportWorkspaceGoal(
  ctx: PreviewToolContext,
  input: z.infer<typeof reportGoalInput>,
) {
  const { scope, streamId, startedAt, human, notice } = await liveGoalTurn(ctx)
  if ((input.disposition === 'continue') !== Boolean(input.continuation))
    throw new AppError(
      400,
      'invalid_goal_report',
      'A continuation requires a wake time and instruction',
    )
  const goal = await workspaceGoals().findOne({
    ...goalsRunBy(scope),
    _id: input.goal_id,
    revision: input.expected_revision,
    state: 'active' as const,
  })
  if (!goal) throw changedGoal()
  const groupHuman =
    goal.coordinator && ctx.userId === scope.ownerId
      ? (await groupGoalSource(scope.teamId, scope.sessionId, notice))?.group.sessionId ===
        goal.sessionId
      : false
  const userTurn = goal.coordinator ? groupHuman : human
  if (goal.coordinator && !(await goalGroupForBot(scope.teamId, goal.sessionId, scope.sessionId)))
    throw changedGoal()
  if (!userTurn && goal.inFlight?.streamId !== streamId) throw changedGoal()
  const match = {
    _id: goal._id,
    state: goal.state,
    revision: goal.revision,
    generation: goal.generation,
  }
  if (
    input.disposition === 'completed' &&
    !input.evidence_artifact_ids.length &&
    !goal.evidenceCheckpoints?.length &&
    !goal.verification
  )
    throw new AppError(
      400,
      'missing_goal_evidence',
      'Publish the result and pass its file transfer group ID',
    )
  if (
    goal.report?.streamId === streamId &&
    goal.report.disposition === 'continue' &&
    !goal.report.fromCapture
  )
    throw new AppError(409, 'goal_deferred', 'This turn already scheduled the Goal’s continuation')
  const report: GoalReport = {
    streamId,
    startedAt,
    actorId: ctx.userId,
    progress: input.progress,
    disposition: input.disposition,
    evidenceIds: [...new Set(input.evidence_artifact_ids)],
    ...(input.continuation
      ? {
          wake: {
            at: new Date(input.continuation.at),
            instruction: input.continuation.instruction,
          },
        }
      : {}),
  }
  const normalize = (value: string) => value.trim().replace(/\s+/gu, ' ')
  if (
    !userTurn &&
    report.wake &&
    goal.wake &&
    normalize(goal.progress) === normalize(report.progress) &&
    normalize(goal.wake.instruction) === normalize(report.wake.instruction) &&
    (!report.evidenceIds.length ||
      !(
        await verifyWorkspaceGoalEvidence(
          { ...scope, ...report },
          undefined,
          await contributedEvidence(goal, report.evidenceIds),
        )
      ).passed)
  ) {
    report.disposition = 'blocked'
    report.progress = 'The last continuation repeated the same progress and next step.'
    delete report.wake
  }

  const revised = await workspaceGoals().findOneAndUpdate(
    match,
    {
      $set: {
        report,
        updatedAt: new Date(),
        ...(report.disposition === 'completed' ? { workState: 'completion_pending' } : {}),
      },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )
  if (!revised) throw changedGoal()
  return goalView(revised)
}

/** A successful native turn and its durable transcript must precede any further Goal work. */
export async function settleWorkspaceGoals(scope: GoalScope, streamId: string, completed: boolean) {
  await settleGoalContributions(scope, streamId, completed)
  const goals = await workspaceGoals()
    .find({
      teamId: scope.teamId,
      state: 'active',
      $and: [
        goalsRunBy(scope),
        { $or: [{ 'report.streamId': streamId }, { 'inFlight.streamId': streamId }] },
      ],
    })
    .toArray()

  for (const goal of goals) {
    const maySettle =
      completed &&
      (!goal.coordinator ||
        Boolean(await goalGroupForBot(scope.teamId, goal.sessionId, scope.sessionId)))
    const report = goal.report?.streamId === streamId ? goal.report : undefined
    let checkpoints = goal.evidenceCheckpoints ?? []
    let verdict: Awaited<ReturnType<typeof verifyWorkspaceGoalEvidence>> | undefined
    if (maySettle && report && (report.disposition === 'completed' || report.evidenceIds.length)) {
      try {
        const finishing = report.disposition === 'completed'
        const selected = [...new Set([
          ...report.evidenceIds,
          ...(finishing ? (goal.verification?.accepted ?? []).map((item) => item.groupId) : []),
        ])]
        // Peer evidence always goes through the live Group membership check; only
        // this coordinator's own verified source scopes are retained directly.
        const contributions = await contributedEvidence(goal, selected)
        const current = currentGoalEvidence({
          teamId: scope.teamId,
          sessionId: scope.sessionId,
          actorId: report.actorId,
          startedAt: report.startedAt,
          evidenceIds: report.evidenceIds,
        }, checkpoints, contributions)
        if (finishing || current.evidenceIds.length) {
          const checked = await verifyWorkspaceGoalEvidence(
            current,
            finishing ? goal.verification : undefined,
            finishing ? [...checkpoints, ...contributions] : [],
          )
          // Only actual ready storage objects become progress checkpoints. A
          // final check drops expired/unavailable checkpoints rather than
          // allowing them to block every future attempt.
          checkpoints = retainGoalEvidence(
            checkpoints, current, new Set(checked.confirmedEvidenceIds), finishing,
          )
          if (finishing) verdict = checked
        }
      } catch (error: unknown) {
        logError('agent.goal.evidence_verification_failed', error, { session_id: scope.sessionId })
      }
    }
    const evidence = verdict?.passed === true
    const retry =
      verdict?.verification &&
      !evidence &&
      verdict.verification.attemptsUsed < verdict.verification.attempt_limit
        ? {
            at: new Date(),
            instruction: 'Repair the remaining Goal requirements.\n' + verdict.remaining.join('\n'),
          }
        : undefined
    const wake = maySettle ? (retry ?? report?.wake) : undefined
    const waiting = maySettle && report?.disposition === 'wait'
    const progress = !maySettle
      ? 'The Goal turn did not finish. Review the conversation before continuing.'
      : !report
        ? 'The Goal turn finished without reporting its progress.'
        : report.disposition === 'completed' && !evidence
          ? verdict?.remaining.join(' ') || 'The published evidence could not be verified.'
          : report.progress
    const blocked = !evidence && !wake && !waiting
    const settled = await workspaceGoals().updateOne(
      {
        _id: goal._id,
        revision: goal.revision,
        generation: goal.generation,
        state: 'active',
      },
      {
        $set: {
          progress,
          updatedAt: new Date(),
          state: evidence ? 'completed' : 'active',
          workState: evidence || wake ? 'ready' : waiting ? 'waiting' : 'blocked',
          ...(wake ? { wake } : {}),
          ...(evidence && verdict ? { evidenceIds: verdict.evidenceIds } : {}),
          ...(checkpoints.length ? { evidenceCheckpoints: checkpoints } : {}),
          ...(verdict?.verification ? { verification: verdict.verification } : {}),
        },
        $unset: {
          report: '',
          inFlight: '',
          ...(!wake ? { wake: '' } : {}),
          ...(evidence ? { evidenceReadyAt: '' } : {}),
          ...(!checkpoints.length ? { evidenceCheckpoints: '' } : {}),
        },
        $inc: { revision: 1 },
      },
    )

    if (settled.modifiedCount && blocked && goal.workState !== 'blocked')
      void recordProactiveSignal({
        teamId: goal.teamId,
        ownerId: goal.ownerId,
        sessionId: goalExecutionScope(goal).sessionId,
        kind: 'goal_blocked',
        severity: 'info',
        topicKey: `goal:${goal._id}`,
        summary: `Goal "${goal.title}" is blocked: ${progress}`,
        ref: { type: 'goal', id: goal._id },
        dedupeKey: `goal_blocked:${goal._id}:${String(goal.revision + 1)}`,
      })
  }
}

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

function changedGoal() {
  return new AppError(409, 'goal_changed', 'The Goal changed. Reload it before trying again.')
}
