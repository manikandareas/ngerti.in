import { isDeepStrictEqual } from 'node:util'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { agentConversations, getConversationBySessionId } from './db'
import { isBot } from './db/read-state'
import { canReplyIn } from './devices/conversation-computer'
import { activeRunForSession, agentRuns } from './run-admission'
import { requestAgentRunCancellation } from './run-store'
import { verifyWorkspaceGoalEvidence } from './workspace-goal-evidence'

import type {
  BoardCard,
  BoardEvidence,
  BoardReport,
  BoardScope,
  newBoardCard,
} from './workspace-board-contracts'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { z } from 'zod'

export const workspaceBoard = () => db().collection<BoardCard>('agent_workspace_board')

export async function setupWorkspaceBoardIndexes() {
  await workspaceBoard().createIndex({ teamId: 1, ownerId: 1, updatedAt: -1 })
  await workspaceBoard().createIndex({ startRequested: 1, state: 1, updatedAt: 1 })
  await workspaceBoard().createIndex({ 'currentRun.streamId': 1 }, { sparse: true })
}

function cardView(card: BoardCard) {
  return {
    id: card._id,
    revision: card.revision,
    title: card.title,
    assignee_agent_id: card.assignee_agent_id,
    assignee_name: card.assigneeName,
    reviewer_agent_id: card.reviewer_agent_id,
    reviewer_name: card.reviewerName,
    state: card.state,
    dependency_ids: card.dependency_ids,
    start_requested: card.startRequested,
    required_artifact_name: card.required_artifact_name,
    blocker: card.blocker ?? null,
    submission: card.summary ? { summary: card.summary } : null,
    review_feedback: card.feedback ?? null,
    review_decision: card.review ?? null,
    run_status: card.outcomeUnknown
      ? 'unknown'
      : card.stopRequested
        ? 'cancel_requested'
        : card.currentRun
          ? 'running'
          : card.startRequested
            ? 'queued'
            : null,
    claimed_at: card.currentRun?.startedAt.toISOString() ?? null,
    work_session_id: card.workStarted ? card.workSessionId : null,
    review_session_id: card.reviewStarted ? card.reviewSessionId : null,
    artifacts:
      card.state === 'done'
        ? (card.candidate?.files.map((file) => ({ ...file, sessionId: card.workSessionId })) ?? [])
        : [],
  }
}

export async function listBoard(scope: BoardScope) {
  const [cards, bots] = await Promise.all([
    workspaceBoard().find(scope).sort({ createdAt: -1 }).toArray(),
    agentConversations()
      .find(
        {
          teamId: scope.teamId,
          userId: scope.ownerId,
          avatar: { $type: 'string' },
          kind: { $ne: 'channel' },
          archivedAt: { $exists: false },
        },
        { projection: { _id: 0, sessionId: 1, title: 1 } },
      )
      .sort({ title: 1 })
      .toArray(),
  ])
  return {
    cards: cards.map(cardView),
    bots: bots.map(({ sessionId, title }) => ({ id: sessionId, name: title })),
  }
}

export async function getBoardBot(scope: BoardScope, id: string) {
  const bot = await getConversationBySessionId(id)
  if (
    !bot ||
    bot.teamId !== scope.teamId ||
    bot.userId !== scope.ownerId ||
    bot.archivedAt ||
    !isBot(bot) ||
    !(await canReplyIn(bot, scope.ownerId))
  )
    throw new AppError(404, 'board_bot_not_found', 'Bot is unavailable')
  return bot
}

async function findBoardCard(scope: BoardScope, id: string) {
  const card = await workspaceBoard().findOne({ ...scope, _id: id })
  if (!card) throw new AppError(404, 'board_card_not_found', 'Card not found')
  return card
}

export async function boardPrerequisites(
  card: Pick<BoardCard, 'ownerId' | 'teamId' | 'dependency_ids'>,
) {
  const { teamId, ownerId, dependency_ids } = card
  if (!dependency_ids.length) return []
  const items = await workspaceBoard()
    .find({ teamId, ownerId, _id: { $in: dependency_ids } })
    .toArray()
  if (items.length !== dependency_ids.length)
    throw new AppError(404, 'board_dependency_not_found', 'Prerequisite card is unavailable')
  return items
}

export async function createBoardCard(scope: BoardScope, input: z.infer<typeof newBoardCard>) {
  const { id, ...data } = input
  if (input.dependency_ids.includes(id) || input.assignee_agent_id === input.reviewer_agent_id)
    throw new AppError(
      400,
      'invalid_board_assignment',
      'Choose distinct Bots and existing prerequisite cards',
    )
  data.dependency_ids = [...new Set(data.dependency_ids)]
  const getExisting = async () => {
    const existing = await workspaceBoard().findOne({ ...scope, _id: id })
    if (!existing) return null
    const saved = Object.fromEntries(
      Object.keys(data).map((key) => [key, existing[key as keyof typeof data]]),
    )
    if (!isDeepStrictEqual(saved, data)) throw changedCard()
    return cardView(existing)
  }
  const existing = await getExisting()
  if (existing) return existing
  const [worker, reviewer, prerequisites] = await Promise.all([
    getBoardBot(scope, data.assignee_agent_id),
    data.reviewer_agent_id ? getBoardBot(scope, data.reviewer_agent_id) : null,
    boardPrerequisites({ ...scope, dependency_ids: data.dependency_ids }),
  ])
  const now = new Date()
  const card: BoardCard = {
    ...scope,
    ...data,
    _id: id,
    assigneeName: worker.title,
    reviewerName: reviewer?.title ?? null,
    workSessionId: crypto.randomUUID(),
    reviewSessionId: reviewer ? crypto.randomUUID() : null,
    revision: 1,
    state: prerequisites.some(({ state }) => state !== 'done') ? 'waiting' : 'ready',
    stage: 'work',
    startRequested: false,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await workspaceBoard().insertOne(card)
    return cardView(card)
  } catch (error) {
    if ((error as { code?: number })?.code !== 11000) throw error
    const raced = await getExisting()
    if (raced) return raced
    throw changedCard()
  }
}

export async function changeBoardCard(
  scope: BoardScope,
  id: string,
  revision: number,
  command: 'start' | 'stop' | 'resume',
  information = '',
) {
  const card = await findBoardCard(scope, id)
  if (card.revision !== revision) throw changedCard()
  if (command === 'stop') {
    if (!card.startRequested || card.stopRequested) throw changedCard()
  } else if (command === 'resume') {
    if (card.state !== 'blocked' || card.outcomeUnknown) throw changedCard()
  } else if (card.startRequested || !['ready', 'waiting'].includes(card.state)) throw changedCard()
  const queuedState =
    card.stage === 'review' ? 'review' : card.dependency_ids.length ? 'waiting' : 'running'
  const change: Partial<BoardCard> =
    command === 'stop'
      ? card.currentRun
        ? { stopRequested: true }
        : {
            state: 'blocked',
            startRequested: false,
            blocker: 'The card was stopped before the turn began.',
          }
      : {
          state: queuedState,
          startRequested: true,
          ...(information ? { resumeContext: information } : {}),
        }
  const saved = await workspaceBoard().findOneAndUpdate(
    { ...scope, _id: id, revision },
    {
      $set: { ...change, updatedAt: new Date() },
      ...(command === 'stop' ? {} : { $unset: { blocker: '', outcomeUnknown: '' } }),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )
  if (!saved) throw changedCard()
  if (command === 'stop' && saved.currentRun) {
    const { streamId } = saved.currentRun
    const local = agentRuns.get(`${scope.ownerId}:${streamId}`)
    if (local && !local.done) local.abortController.abort()
    else
      await requestAgentRunCancellation(scope.ownerId, streamId).catch((error: unknown) => {
        logError('agent.board.cancel_failed', error, { stream_id: streamId })
      })
  }
  return cardView(saved)
}

async function verifyEvidence(
  card: BoardCard,
  sessionId: string,
  startedAt: Date,
  ids: string[],
): Promise<BoardEvidence | null> {
  const groupIds = [...new Set(ids)]
  const files = groupIds.length
    ? await verifyWorkspaceGoalEvidence({
        teamId: card.teamId,
        actorId: card.ownerId,
        sessionId,
        startedAt,
        evidenceIds: groupIds,
      })
    : null
  if (files && !files.passed) return null
  if (
    card.required_artifact_name &&
    !files?.files.some(({ name }) => name === card.required_artifact_name)
  )
    return null
  return { sessionId, startedAt, groupIds, files: files?.files ?? [] }
}

export async function verifyBoardCandidate(card: BoardCard) {
  const evidence = card.candidate
  return (
    evidence &&
    (await verifyEvidence(card, evidence.sessionId, evidence.startedAt, evidence.groupIds))
  )
}

export async function reportBoardCard(ctx: PreviewToolContext, report: BoardReport) {
  const conversation = await getConversationBySessionId(ctx.sessionId)
  const live = conversation?.claudeCodePreviewContext
  if (
    !conversation ||
    conversation.userId !== ctx.userId ||
    conversation.teamId !== ctx.teamId ||
    !ctx.turnKey ||
    live?.activeTurnKey !== ctx.turnKey ||
    !(await getTeamMembership(ctx.userId, ctx.teamId))
  )
    throw new AppError(
      403,
      'board_requires_run',
      'A card report requires its current authorized run',
    )
  const scope = { ownerId: ctx.userId, teamId: ctx.teamId }
  const active = await activeRunForSession(scope.ownerId, ctx.sessionId)
  if (!active || active.actorUserId !== ctx.userId || active.streamId !== live.activeTurnStreamId)
    throw new AppError(
      403,
      'board_requires_run',
      'A card report requires its current authorized run',
    )
  const binding = {
    ...scope,
    'currentRun.sessionId': ctx.sessionId,
    'currentRun.streamId': active.streamId,
    stopRequested: { $ne: true },
  }
  const card = await workspaceBoard().findOne(binding)
  if (!card || !card.currentRun || (card.stage === 'review') !== (report.kind === 'review'))
    throw new AppError(
      403,
      'board_requires_run',
      'This action is unavailable in the current card run',
    )
  if (report.kind === 'submit') {
    report.artifact_ids = [...new Set(report.artifact_ids)]
    if (
      !(await verifyEvidence(card, ctx.sessionId, card.currentRun.startedAt, report.artifact_ids))
    )
      throw new AppError(
        409,
        'board_invalid_evidence',
        'Publish the required file and use download IDs from this run',
      )
  }
  if (card.report && isDeepStrictEqual(card.report, report)) return { submitted: true }
  if (card.report) throw changedCard()
  const saved = await workspaceBoard().updateOne(
    { ...binding, _id: card._id, revision: card.revision },
    {
      $set: { report, updatedAt: new Date() },
      $inc: { revision: 1 },
    },
  )
  if (!saved.modifiedCount) throw changedCard()
  return { submitted: true }
}

export async function settleBoardRun(
  scope: BoardScope & { sessionId: string },
  streamId: string,
  outcome: 'completed' | 'interrupted' | 'unknown',
) {
  const { sessionId, ...owner } = scope
  const binding = { ...owner, 'currentRun.sessionId': sessionId, 'currentRun.streamId': streamId }
  const card = await workspaceBoard().findOne(binding)
  if (!card?.currentRun) return
  const report = card.report
  let changes: Partial<BoardCard> = { state: 'blocked', startRequested: false }
  if (outcome === 'unknown') {
    changes.blocker = 'The run outcome needs confirmation before the card can continue.'
    changes.outcomeUnknown = true
  } else if (outcome === 'interrupted' || card.stopRequested) {
    changes.blocker = 'The turn stopped before delivering a confirmed result.'
  } else if (report?.kind === 'block') {
    changes.blocker = report.blocker
  } else if (card.stage === 'work' && report?.kind === 'submit') {
    const candidate = await verifyEvidence(
      card,
      sessionId,
      card.currentRun.startedAt,
      report.artifact_ids,
    )
    if (!candidate) changes.blocker = 'The required published result could not be verified.'
    else
      changes = card.reviewer_agent_id
        ? {
            state: 'review',
            stage: 'review',
            startRequested: true,
            candidate,
            summary: report.summary,
          }
        : { state: 'done', startRequested: false, candidate, summary: report.summary }
  } else if (card.stage === 'review' && report?.kind === 'review') {
    const { decision, findings } = report
    const review = { decision, findings }
    if (decision === 'request_changes')
      changes = {
        state: 'running',
        stage: 'work',
        startRequested: true,
        review,
        feedback: findings,
      }
    else if (await verifyBoardCandidate(card))
      changes = { state: 'done', startRequested: false, review }
    else changes.blocker = 'The submitted files are no longer available to approve.'
  } else
    changes.blocker =
      card.stage === 'review'
        ? 'The reviewer finished without recording a decision.'
        : 'The worker finished without submitting the required result.'
  const written = await workspaceBoard().updateOne(
    { ...binding, _id: card._id, revision: card.revision },
    {
      $set: { ...changes, updatedAt: new Date() },
      $unset: {
        currentRun: '',
        report: '',
        stopRequested: '',
        ...(changes.blocker ? {} : { blocker: '' }),
      },
      $inc: { revision: 1 },
    },
  )
  if (!written.modifiedCount && outcome !== 'unknown')
    await settleBoardRun(scope, streamId, outcome)
}

function changedCard() {
  return new AppError(
    409,
    'board_card_changed',
    'The card changed or cannot perform this action. Reload it and try again.',
  )
}
