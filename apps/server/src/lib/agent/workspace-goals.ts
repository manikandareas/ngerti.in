import { z } from 'zod'
import { liveGoalTurn, workspaceGoals } from './workspace-goal-context'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { recordProactiveSignal } from './proactive-signals'
import { contributedEvidence, settleGoalContributions } from './workspace-goal-contributions'
import { currentGoalEvidence, retainGoalEvidence } from './workspace-goal-checkpoints'
import { verifyWorkspaceGoalEvidence } from './workspace-goal-evidence'
import { goalGroupForBot, groupGoalSource } from './workspace-group-goals'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

import {
  reportGoalInput,
  goalsRunBy,
  changedGoal,
  goalView,
  goalExecutionScope,
} from './workspace-goal-data'
import type { GoalReport, GoalScope } from './workspace-goal-data'

export { liveGoalTurn, workspaceGoals } from './workspace-goal-context'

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
        const selected = [
          ...new Set([
            ...report.evidenceIds,
            ...(finishing ? (goal.verification?.accepted ?? []).map((item) => item.groupId) : []),
          ]),
        ]
        // Peer evidence always goes through the live Group membership check; only
        // this coordinator's own verified source scopes are retained directly.
        const contributions = await contributedEvidence(goal, selected)
        const current = currentGoalEvidence(
          {
            teamId: scope.teamId,
            sessionId: scope.sessionId,
            actorId: report.actorId,
            startedAt: report.startedAt,
            evidenceIds: report.evidenceIds,
          },
          checkpoints,
          contributions,
        )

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
            checkpoints,
            current,
            new Set(checked.confirmedEvidenceIds),
            finishing,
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

export {
  reportGoalInput,
  captureGoalInput,
  goalControlInput,
  goalAssignmentInput,
  setupWorkspaceGoalIndexes,
  goalExecutionScope,
  goalsRunBy,
  listWorkspaceGoals,
  listTeamGoals,
} from './workspace-goal-data'
export type { GoalScope, WorkspaceGoal } from './workspace-goal-data'
export { captureWorkspaceGoal } from './workspace-goal-capture'
export { controlWorkspaceGoal, assignGroupGoal } from './workspace-goal-control'
