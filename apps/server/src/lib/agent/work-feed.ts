import { AppError } from '@/lib/errors'
import { generalAccessOf } from './db/access'
import { agentConversations } from './db/shared'
import { canReplyIn } from './devices/conversation-computer'
import { assertWorkTarget, audienceCanRead, reconcileWorkLink, workLinks } from './work-links'
import type { AgentConversation } from './db/shared'
import type { WorkLink } from './work-links'
import { readState } from './work-read-state'

const pageSize = 20

function linkScope(origin: AgentConversation, viewerId: string) {
  if (!origin.teamId || origin.archivedAt || origin.memberArchivedAt?.[viewerId]) return

  return { teamId: origin.teamId, userId: viewerId, originId: origin.sessionId }
}

export async function linkedWorkPage(origin: AgentConversation, viewerId: string, before?: string) {
  const scope = linkScope(origin, viewerId)

  if (!scope) return { items: [] }
  const cursor = before
    ? await workLinks().findOne({ ...scope, _id: before }, { projection: { createdAt: 1 } })
    : null

  if (before && !cursor) return { items: [] }
  const rows = await workLinks()
    .find({
      ...scope,
      ...(cursor
        ? {
            $or: [
              { createdAt: { $lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
            ],
          }
        : {}),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(pageSize + 1)
    .toArray()
  const page = rows.slice(0, pageSize)
  const items = await presentWork(origin, viewerId, scope.teamId, page)

  return { items, ...(rows.length > pageSize ? { next: page.at(-1)!._id } : {}) }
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
  links: WorkLink[],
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
        task.workspace?.workspaceId !== link.workspaceId ||
        task.workspace?.projectId !== link.projectId
      )
        return
      if (origin.kind === 'channel' && !audienceCanRead(origin, task)) return
      try {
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
      const state = await readState(task, { ...link, status: accepted })
      const shared =
        origin.group ||
        generalAccessOf(origin) !== 'none' ||
        origin.participantIds?.some((id) => id !== viewerId)

      const canAnswer =
        !shared && state.questionIds.length > 0 && (await canReplyIn(task, viewerId))

      return {
        id: link._id,
        sourceId: link.sourceId,
        sessionId: task.sessionId,
        originMessageId: link.originMessageId,
        title: task.title,
        mode: task.workspace?.projectId ? 'code' : 'flow',
        at: link.createdAt,
        status: state.status,
        revision: state.revision,
        runId: state.runId,
        ...(!shared
          ? {
              summary: state.report?.slice(0, 420),
              review: link.review
                ? {
                    state: link.review.state,
                    criteria: link.review.criteria,
                    version: link.review.version,
                    outcome: link.review.outcome,
                    feedback: link.review.feedback,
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
