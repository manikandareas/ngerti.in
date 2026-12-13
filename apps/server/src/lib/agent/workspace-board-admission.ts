import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { getConversationBySessionId } from './db'
import { hasPendingUserMessages } from './pending-messages'
import { claimAgentRunForSession } from './run-admission'
import {
  boardPrerequisites,
  getBoardBot,
  verifyBoardCandidate,
  workspaceBoard,
} from './workspace-board'
import { emitBoardChangeById } from './workspace-board-store'
import type { BoardCard } from './workspace-board-contracts'

async function blockBeforeDispatch(card: BoardCard, blocker: string) {
  await workspaceBoard().updateOne(
    { _id: card._id, revision: card.revision, currentRun: { $exists: false } },
    {
      $set: { runState: 'blocked', startRequested: false, blocker, updatedAt: new Date() },
      $inc: { revision: 1 },
    },
  )
  emitBoardChangeById(card.boardId, card._id)
}

export async function prepareBoardDispatch(card: BoardCard, stopped: () => boolean) {
  const { teamId } = card
  const reviewing = card.stage === 'review'
  const ownerId = reviewing ? (card.reviewerOwnerId ?? card.ownerId) : card.ownerId
  const scope = { ownerId, teamId }
  const parentId = reviewing ? card.reviewer_agent_id : card.assignee_agent_id

  if (!parentId) {
    await blockBeforeDispatch(card, 'The assigned Bot is unavailable.')

    return
  }
  if (!(await getTeamMembership(ownerId, teamId))) {
    await blockBeforeDispatch(card, 'Access to this Team has changed.')

    return
  }
  const bot = await getBoardBot(scope, parentId).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) return null
    throw error
  })

  if (!bot) {
    await blockBeforeDispatch(card, 'The assigned Bot is unavailable.')

    return
  }
  const prerequisites = reviewing
    ? []
    : await boardPrerequisites(card).catch((error: unknown) => {
        if (error instanceof AppError && error.status === 404) return null
        throw error
      })

  if (!prerequisites) {
    // An archived prerequisite never finishes; block instead of retrying every sweep.
    await blockBeforeDispatch(card, 'A prerequisite card was archived. Update its prerequisites.')

    return
  }
  if (prerequisites.some(({ isDone }) => !isDone)) return

  const sources = reviewing ? [card] : prerequisites
  const candidates = await Promise.all(
    sources.map((item) => {
      // A prerequisite completed manually (dragged to Done with no Bot submission or required file)
      // has no candidate deliverable to verify and should unblock dependent cards.
      if (!reviewing && !item.candidate && !item.required_artifact_name) {
        return Promise.resolve({
          sessionId: '',
          startedAt: item.updatedAt,
          groupIds: [],
          files: [],
        })
      }

      return verifyBoardCandidate(item)
    }),
  )

  if (candidates.some((evidence) => !evidence)) {
    if (reviewing) {
      await workspaceBoard().updateOne(
        { _id: card._id, revision: card.revision, currentRun: { $exists: false } },
        {
          $set: {
            runState: 'blocked',
            stage: 'work',
            startRequested: false,
            blocker: 'The submitted files expired. Resume to produce a new result.',
            updatedAt: new Date(),
          },
          $inc: { revision: 1 },
        },
      )
    } else await blockBeforeDispatch(card, 'A prerequisite deliverable is no longer available.')

    return
  }
  const attachmentIds = new Set(candidates.flatMap((evidence) => evidence?.groupIds ?? []))

  if (attachmentIds.size > 20) {
    await blockBeforeDispatch(card, 'The prerequisite results exceed the attachment limit.')

    return
  }

  // Validate any existing Task before claiming, and avoid creating shells/worktrees until claimed.
  const existingSessionId = reviewing ? card.reviewSessionId : card.workSessionId
  const sessionId = existingSessionId ?? randomUUID()
  const locale = bot.metadata?.locale ?? 'en-US'
  const target = existingSessionId ? await getConversationBySessionId(existingSessionId) : null

  if (
    existingSessionId &&
    (!target ||
      target.archivedAt ||
      target.teamId !== teamId ||
      target.userId !== ownerId ||
      target.parentSessionId !== parentId)
  ) {
    await blockBeforeDispatch(card, 'The card’s Task is unavailable.')

    return
  }

  if (existingSessionId && (await hasPendingUserMessages(ownerId, sessionId))) return
  const release = await claimAgentRunForSession(ownerId, sessionId).catch((error: unknown) => {
    logError('agent.board.claim_failed', error, { session_id: sessionId })

    return null
  })

  if (!release) return
  if (stopped()) {
    release()

    return
  }

  return {
    teamId,
    reviewing,
    ownerId,
    scope,
    parentId,
    bot,
    sources,
    candidates,
    sessionId,
    locale,
    target,
    release,
  }
}
