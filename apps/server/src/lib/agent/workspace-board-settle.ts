import {
  emitBoardChangeById,
  recordBoardActivity,
  workspaceBoard,
  workspaceBoardColumns,
} from './workspace-board-store'
import type { BoardCard, BoardColumn, BoardScope } from './workspace-board-contracts'

import { verifyEvidence, verifyBoardCandidate } from './workspace-board-report'
import { nextColumnOrder } from './workspace-board-card-data'

async function findCategoryColumn(boardId: string, category: BoardColumn['category']) {
  return workspaceBoardColumns().findOne({ boardId, category }, { sort: { order: 1, _id: 1 } })
}

export async function settleBoardRun(
  scope: BoardScope & { sessionId: string },
  streamId: string,
  outcome: 'completed' | 'interrupted' | 'unknown',
  attempt = 0,
) {
  const { sessionId, teamId, ownerId } = scope
  const binding = {
    teamId,
    $or: [{ ownerId }, { stage: 'review' as const, reviewerOwnerId: ownerId }],
    'currentRun.sessionId': sessionId,
    'currentRun.streamId': streamId,
  }
  const card = await workspaceBoard().findOne(binding)

  if (!card?.currentRun) return
  const report = card.report

  let changes: Partial<BoardCard> = { runState: 'blocked', startRequested: false }
  let activityText: string
  let clearFeedback = false

  if (outcome === 'unknown') {
    changes.runState = 'unknown'
    changes.blocker = 'The run outcome needs confirmation before the card can continue.'
    changes.outcomeUnknown = true
    activityText = 'ended with unknown outcome — requires confirmation'
  } else if (outcome === 'interrupted' || card.stopRequested) {
    changes.blocker = 'The turn stopped before delivering a confirmed result.'
    activityText = 'stopped before delivering a confirmed result'
  } else if (report?.kind === 'block') {
    changes.blocker = report.blocker
    activityText = `reported blocker: ${report.blocker}`
  } else if (card.stage === 'work' && report?.kind === 'submit') {
    const candidate = await verifyEvidence(
      card,
      sessionId,
      card.currentRun.startedAt,
      report.artifact_ids,
    )

    if (!candidate) {
      changes.blocker = 'The required published result could not be verified.'
      activityText = 'submission failed deliverable verification'
    } else if (card.reviewer_agent_id) {
      const reviewCol = await findCategoryColumn(card.boardId, 'review')
      const movePatch =
        reviewCol && reviewCol._id !== card.columnId
          ? {
              columnId: reviewCol._id,
              order: await nextColumnOrder(card.boardId, reviewCol._id),
              isDone: false,
            }
          : reviewCol
            ? { isDone: false }
            : {}

      changes = {
        ...movePatch,
        runState: 'queued',
        stage: 'review',
        startRequested: true,
        candidate,
        summary: report.summary,
      }
      activityText = reviewCol
        ? `submitted work → moved to ${reviewCol.name} for review`
        : 'submitted work for review'
    } else {
      const doneCol = await findCategoryColumn(card.boardId, 'done')
      const movePatch =
        doneCol && doneCol._id !== card.columnId
          ? { columnId: doneCol._id, order: await nextColumnOrder(card.boardId, doneCol._id) }
          : {}

      changes = {
        ...movePatch,
        isDone: true,
        runState: 'idle',
        stage: 'work',
        startRequested: false,
        candidate,
        summary: report.summary,
      }
      clearFeedback = true
      activityText = doneCol ? `submitted work → moved to ${doneCol.name}` : 'completed work'
    }
  } else if (card.stage === 'review' && report?.kind === 'review') {
    const { decision, findings } = report
    const review = { decision, findings }

    if (decision === 'request_changes') {
      const startedCol = await findCategoryColumn(card.boardId, 'started')
      const movePatch =
        startedCol && startedCol._id !== card.columnId
          ? {
              columnId: startedCol._id,
              order: await nextColumnOrder(card.boardId, startedCol._id),
              isDone: false,
            }
          : startedCol
            ? { isDone: false }
            : {}

      changes = {
        ...movePatch,
        runState: 'queued',
        stage: 'work',
        startRequested: true,
        review,
        feedback: findings,
      }
      activityText = startedCol
        ? `requested changes → returned to ${startedCol.name}`
        : 'requested changes'
    } else if (await verifyBoardCandidate(card)) {
      const doneCol = await findCategoryColumn(card.boardId, 'done')
      const movePatch =
        doneCol && doneCol._id !== card.columnId
          ? { columnId: doneCol._id, order: await nextColumnOrder(card.boardId, doneCol._id) }
          : {}

      changes = {
        ...movePatch,
        isDone: true,
        runState: 'idle',
        stage: 'work',
        startRequested: false,
        review,
      }
      clearFeedback = true
      activityText = doneCol ? `approved review → moved to ${doneCol.name}` : 'approved review'
    } else {
      changes.stage = 'work'
      changes.blocker = 'The submitted files are no longer available to approve.'
      activityText = 'could not approve — submitted files expired'
    }
  } else {
    changes.blocker =
      card.stage === 'review'
        ? 'The reviewer finished without recording a decision.'
        : 'The worker finished without submitting the required result.'
    activityText = changes.blocker
  }

  const written = await workspaceBoard().updateOne(
    { ...binding, _id: card._id, revision: card.revision },
    {
      $set: { ...changes, updatedAt: new Date() },
      $unset: {
        currentRun: '',
        report: '',
        stopRequested: '',
        resumeContext: '',
        nextAttemptAt: '',
        ...(clearFeedback ? { feedback: '' } : {}),
        ...(changes.blocker ? {} : { blocker: '' }),
      },
      $inc: { revision: 1 },
    },
  )

  if (!written.modifiedCount) {
    // A concurrent write bumped the revision: re-read and settle again (bounded retries).
    if (outcome !== 'unknown' && attempt < 5) {
      await settleBoardRun(scope, streamId, outcome, attempt + 1)
    }

    return
  }

  const actorName =
    card.stage === 'review' ? (card.reviewerName ?? 'Reviewer') : (card.assigneeName ?? 'Bot')

  await recordBoardActivity({
    boardId: card.boardId,
    cardId: card._id,
    teamId: card.teamId,
    authorType: 'bot',
    authorId:
      card.stage === 'review'
        ? (card.reviewer_agent_id ?? 'reviewer')
        : (card.assignee_agent_id ?? 'worker'),
    authorName: actorName,
    body: activityText,
  })
  emitBoardChangeById(card.boardId, card._id)
}
