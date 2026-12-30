import { AppError } from '@/lib/errors'
import { isPrivateDestination } from './chief-store'
import { generalAccessOf } from './db/access'
import { agentConversations } from './db/shared'
import { canReplyIn } from './devices/conversation-computer'
import { resolveWorkChat } from './work-chat'
import { assertWorkTarget, audienceCanRead, reconcileWorkLink, workLinks } from './work-links'
import type { AgentConversation } from './db/shared'
import { workPage } from './work-feed-query'

import type { CardLink } from './work-feed-query'

import { readState } from './work-read-state'

function linkScope(origin: AgentConversation, viewerId: string) {
  if (!origin.teamId || origin.archivedAt || origin.memberArchivedAt?.[viewerId]) return

  return { teamId: origin.teamId, userId: viewerId, originId: origin.sessionId }
}

export async function linkedWorkPage(origin: AgentConversation, viewerId: string, before?: string) {
  const scope = linkScope(origin, viewerId)

  if (!scope) return { items: [] }
  const { page, active, next } = await workPage(scope, before)
  const items = await presentWork(origin, viewerId, scope.teamId, [...page, ...active])
  const visible = items.filter(
    (row) =>
      page.some((link) => link._id === row.id) ||
      [
        'working',
        'queued',
        'needs_input',
        'waiting',
        'preparing',
        'stopping',
        'blocked',
        'ready',
      ].includes(row.status) ||
      row.review?.state === 'blocked',
  )

  return { items: visible, ...(next && { next }) }
}

// Answer against the exact dispatch, even when many other tasks have since
// been requested in the same chat. The visible page never determines access.
export async function canAnswerLinkedQuestion(
  origin: AgentConversation,
  viewerId: string,
  sessionId: string,
  requestId: string,
) {
  const scope = linkScope(origin, viewerId)

  if (!scope) return false
  const link = await workLinks().findOne({ ...scope, targetId: sessionId, questionIds: requestId })

  if (!link) return false
  const [card] = await presentWork(origin, viewerId, scope.teamId, [link])

  return !!(card?.canAnswer && card.questionIds?.includes(requestId))
}

async function presentWork(
  origin: AgentConversation,
  viewerId: string,
  teamId: string,
  links: CardLink[],
) {
  if (!links.length) return []
  const ids = [...new Set(links.flatMap((row) => [row.sourceId, row.targetId]))]
  const conversations = await agentConversations()
    .find({ teamId, userId: viewerId, archivedAt: { $exists: false }, sessionId: { $in: ids } })
    .toArray()
  const byId = new Map(conversations.map((row) => [row.sessionId, row]))
  const authorized = new Map<string, Promise<void>>()
  const result = await Promise.all(
    links.map(async (link) => {
      if (origin.kind === 'channel' && !origin.agentSessionIds?.includes(link.sourceId)) return
      if (origin.kind !== 'channel' && link.sourceId !== origin.sessionId) return
      const source = byId.get(link.sourceId)
      const task = byId.get(link.targetId)

      if (
        !task ||
        !source ||
        (task.delegation?.flow &&
          (!source.avatar ||
            task.parentSessionId !== link.sourceId ||
            task.delegation.originId !== origin.sessionId ||
            origin.external)) ||
        task.workspace?.workspaceId !== link.workspaceId ||
        task.workspace?.projectId !== link.projectId
      )
        return
      if (origin.kind === 'channel' && !audienceCanRead(origin, task)) return
      try {
        if (task.delegation?.flow) {
          const authorizedChat = origin.group
            ? await resolveWorkChat(link)
            : isPrivateDestination(origin, { ownerId: viewerId, teamId }, link.sourceId)

          if (!authorizedChat) return
        }
        const key = JSON.stringify([link.sourceId, link.targetId])
        const access =
          authorized.get(key) ??
          assertWorkTarget(
            { userId: viewerId, teamId, sessionId: link.sourceId, locale: 'en' },
            task,
          )

        authorized.set(key, access)
        await access
      } catch (error) {
        if (error instanceof AppError && [403, 404, 409].includes(error.status)) return
        throw error
      }
      const accepted = await reconcileWorkLink(link)
      // Keep the original handoff through revisions. Preparing a Task is not acceptance.
      const handoffAt =
        origin.kind === 'channel' &&
        source.avatar &&
        task.parentSessionId === source.sessionId &&
        task.delegation?.originId === origin.sessionId &&
        (task.delegation.dispatchAcceptedAt ??
          (link.action === 'create' && accepted && (link.acceptedAt ?? link.createdAt)))
      const state = await readState(task, { ...link, status: accepted })
      const shared =
        origin.group ||
        generalAccessOf(origin) !== 'none' ||
        origin.participantIds?.some((id) => id !== viewerId)

      const review = link.review ?? link.previousReview
      const canAnswer =
        !shared && state.questionIds.length > 0 && (await canReplyIn(task, viewerId))

      return {
        id: link._id,
        sourceId: link.sourceId,
        sessionId: task.sessionId,
        originMessageId: link.originMessageId,
        ...(handoffAt && { handoff: { at: handoffAt, text: task.delegation?.acknowledgement } }),
        title: task.title,
        mode: task.workspace?.projectId ? 'code' : 'flow',
        at: link.anchorAt ?? link.createdAt,
        revisionPending: state.revisionPending,
        ...(task.delegation?.flow && !shared
          ? {
              canReply: true,
              streamId: state.streamId,
              canStop: state.canStop,
              queuedFollowUps: state.queuedFollowUps,
              delivery: state.delivery,
            }
          : {}),
        status: state.status,
        revision: state.revision,
        runId: state.runId,
        ...(!shared
          ? {
              summary: task.delegation?.flow ? state.report : state.report?.slice(0, 420),
              reviewId: link.reviewId,
              review: review
                ? {
                    state: review.state,
                    criteria: review.criteria,
                    version: review.version,
                    outcome: review.outcome,
                    feedback: review.feedback,
                  }
                : undefined,
              canAnswer,
              ...(canAnswer ? { questionIds: state.questionIds } : {}),
            }
          : {}),
      }
    }),
  )

  return result.filter((row) => row !== undefined)
}
