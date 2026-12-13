import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { agentRuns } from './run-admission'
import { requestAgentRunCancellation } from './run-store'
import {
  cardView,
  changedBoardResource,
  emitBoardChange,
  getBoardBot,
  recordBoardActivity,
  resolveUserDisplayName,
  workspaceBoard,
} from './workspace-board-store'
import type { BoardCard, BoardScope } from './workspace-board-contracts'

import { findBoardCardWithBoard, boardPrerequisites } from './workspace-board-card-data'

export {
  createBoard,
  createBoardColumn,
  deleteBoardColumn,
  ensureDefaultBoard,
  getBoardBot,
  listBoards,
  reorderBoardColumns,
  requireBoard,
  setupWorkspaceBoardIndexes,
  updateBoard,
  updateBoardColumn,
  workspaceBoard,
  workspaceBoardColumns,
  workspaceBoardComments,
  workspaceBoards,
} from './workspace-board-store'

export async function changeBoardCard(
  scope: BoardScope,
  boardId: string,
  cardId: string,
  revision: number,
  command: 'start' | 'stop' | 'resume',
  information = '',
  actor?: { type: 'user' | 'bot'; id: string; name: string },
) {
  const { board, card } = await findBoardCardWithBoard(scope, boardId, cardId, true)

  if (card.revision !== revision) throw changedBoardResource()

  const activeOwnerId =
    card.stage === 'review' ? (card.reviewerOwnerId ?? card.ownerId) : card.ownerId

  if (command === 'stop') {
    if (!card.startRequested || card.stopRequested) throw changedBoardResource()
    if (activeOwnerId !== scope.ownerId && scope.teamRole !== 'ADMINISTRATOR') {
      throw new AppError(403, 'board_owner_required', 'Only the execution owner can stop this run')
    }
  } else if (command === 'resume') {
    if (card.runState !== 'blocked' || card.outcomeUnknown) throw changedBoardResource()
    const targetBotId = card.stage === 'review' ? card.reviewer_agent_id : card.assignee_agent_id

    if (!targetBotId) {
      throw new AppError(400, 'board_assignee_required', 'Assign a Bot before resuming this card')
    }
    await getBoardBot(scope, targetBotId)
  } else {
    if (card.startRequested || !['idle', 'blocked', 'unknown'].includes(card.runState)) {
      throw changedBoardResource()
    }
    if (!card.assignee_agent_id) {
      throw new AppError(400, 'board_assignee_required', 'Assign a Bot before starting this card')
    }
    await getBoardBot(scope, card.assignee_agent_id)
  }

  const nextStage = command === 'start' ? 'work' : card.stage
  const prereqs =
    command === 'stop'
      ? []
      : await boardPrerequisites({
          teamId: scope.teamId,
          boardId,
          dependency_ids: card.dependency_ids,
        })
  const waitingDeps = nextStage === 'work' && prereqs.some((item) => !item.isDone)

  const change: Partial<BoardCard> =
    command === 'stop'
      ? card.currentRun
        ? { stopRequested: true, runState: 'cancel_requested' }
        : {
            runState: 'blocked',
            startRequested: false,
            blocker: 'The card was stopped before the turn began.',
          }
      : {
          ...(nextStage === 'review'
            ? { reviewerOwnerId: scope.ownerId }
            : { ownerId: scope.ownerId }),
          stage: nextStage,
          runState: waitingDeps ? 'waiting_deps' : 'queued',
          startRequested: true,
          ...(information ? { resumeContext: information } : {}),
        }

  const saved = await workspaceBoard().findOneAndUpdate(
    { _id: cardId, boardId, revision },
    {
      $set: { ...change, updatedAt: new Date() },
      ...(command === 'stop'
        ? {}
        : { $unset: { blocker: '', outcomeUnknown: '', nextAttemptAt: '' } }),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) throw changedBoardResource()

  if (command === 'stop' && saved.currentRun) {
    const { streamId } = saved.currentRun
    const runOwnerId =
      saved.stage === 'review' ? (saved.reviewerOwnerId ?? saved.ownerId) : saved.ownerId
    const local = agentRuns.get(`${runOwnerId}:${streamId}`)

    if (local && !local.done) local.abortController.abort()
    else
      await requestAgentRunCancellation(runOwnerId, streamId).catch((error: unknown) => {
        logError('agent.board.cancel_failed', error, { stream_id: streamId })
      })
  }

  const actorName = actor?.name ?? (await resolveUserDisplayName(scope.ownerId))

  await recordBoardActivity({
    boardId,
    cardId,
    teamId: scope.teamId,
    authorType: actor?.type ?? 'user',
    authorId: actor?.id ?? scope.ownerId,
    authorName: actorName,
    body:
      command === 'stop'
        ? 'requested stop'
        : command === 'resume'
          ? information
            ? `resumed with additional information`
            : 'resumed execution'
          : waitingDeps
            ? 'queued execution (waiting on prerequisites)'
            : 'started execution',
  })
  emitBoardChange(board, cardId)

  return cardView(saved)
}

export { boardPrerequisites } from './workspace-board-card-data'
export {
  getBoardDetail,
  getBoardTrayActivity,
  getBoardCardDetail,
  listBoardComments,
  addBoardComment,
} from './workspace-board-activity'
export { createBoardCard } from './workspace-board-create'
export { updateBoardCard, deleteBoardCard } from './workspace-board-edit'
export { moveBoardCard } from './workspace-board-move'
export { verifyBoardCandidate, reportBoardCard } from './workspace-board-report'
export { settleBoardRun } from './workspace-board-settle'
