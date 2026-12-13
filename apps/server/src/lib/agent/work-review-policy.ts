import { createHash } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { agentConversations } from './db/shared'
import { isPrivateDestination } from './chief-store'
import { openInputRequests } from './db/pending-decision'
import { codeQueue } from './code-queue-store'
import { workPromptIds } from './work-prompts'
import { projectRuns } from './projects/project-runs'
import { hasActiveAgentRunForSession } from './run-admission'
import { assertWorkTarget, workLinks } from './work-links'
import type { Review, WorkLink } from './work-links'

export const changed = () =>
  new AppError(409, 'review_changed', 'This review changed. Check its status before continuing.')
export const denied = () =>
  new AppError(403, 'review_unavailable', 'This review is no longer available.')
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const activeStates = ['watching', 'reviewing'] as const
export const nowPlus = (seconds: number) => new Date(Date.now() + seconds * 1000)
export const maxReviews = 3

export async function participants(link: WorkLink) {
  const { userId, teamId, sourceId, targetId, originId } = link
  const filter = { userId, teamId, archivedAt: { $exists: false } as const }
  const [owner, source, target, channel] = await Promise.all([
    getTeamMembership(userId, teamId),
    agentConversations().findOne({ ...filter, sessionId: sourceId }),
    agentConversations().findOne({ ...filter, sessionId: targetId }),
    originId !== sourceId ? agentConversations().findOne({ ...filter, sessionId: originId }) : null,
  ])

  if (
    !owner ||
    !source ||
    !target ||
    !link.projectId ||
    target.workspace?.projectId !== link.projectId ||
    !link.workspaceId ||
    target.workspace.workspaceId !== link.workspaceId ||
    source.kind === 'channel' ||
    source.generalAccess !== 'none' ||
    source.participantIds?.some((id) => id !== userId) ||
    (originId !== sourceId && !isPrivateDestination(channel, { teamId, ownerId: userId }, sourceId))
  )
    throw denied()
  const actor = { userId, teamId, sessionId: sourceId, locale: source.metadata?.locale ?? 'en' }

  await assertWorkTarget(actor, target)
  const [sourceQueue, queue, active] = await Promise.all([
    codeQueue(userId, sourceId),
    codeQueue(userId, targetId),
    hasActiveAgentRunForSession(userId, targetId),
  ])

  return {
    actor,
    source,
    target,
    held: !!(queue?.hold || sourceQueue?.hold || target.delegation?.cancelledAt),
    waiting:
      active ||
      !!queue?.items.length ||
      !!queue?.delivering.length ||
      !!openInputRequests(target).length ||
      !!openInputRequests(source).length,
  }
}
export async function save(link: WorkLink, patch: Partial<Review>) {
  const previous = link.review!
  const review = { ...previous, ...patch, version: previous.version + 1 }
  const result = await workLinks().updateOne(
    { _id: link._id, 'review.version': previous.version, 'review.state': previous.state },
    { $set: { review } },
  )

  if (!result.matchedCount) throw changed()

  return { ...link, review }
}
export const block = (link: WorkLink, outcome: string) =>
  save(link, { state: 'blocked', outcome, nextCheck: undefined })
export async function latestRun(link: WorkLink) {
  const latest = await projectRuns().findOne(
    {
      ownerId: link.userId,
      teamId: link.teamId,
      sessionId: link.targetId,
      'checkout.workspaceId': link.workspaceId,
      createdAt: { $gte: link.review?.since ?? link.createdAt },
    },
    { sort: { createdAt: -1 } },
  )

  // Another prompt may have changed the checkout while this review was waiting.
  if (latest?.promptMessageId && workPromptIds(link).includes(latest.promptMessageId)) return latest
}
