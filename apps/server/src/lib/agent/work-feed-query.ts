import { agentConversations } from './db/shared'
import { taskReports } from './task-reports'
import { workLinks } from './work-binding'

import type { WorkLink } from './work-binding'

const pageSize = 20

export type CardLink = WorkLink & {
  anchorAt?: Date
  anchorId?: string
  reviewId?: string
  previousReview?: NonNullable<WorkLink['review']>
}

// The first page also includes older work that needs attention. Look up only
// indexed child and report fields before probing runtime and checkout state.
function olderWork(userId: string, teamId: string) {
  return [
    { $skip: pageSize },
    {
      $lookup: {
        from: agentConversations().collectionName,
        localField: 'targetId',
        foreignField: 'sessionId',
        pipeline: [
          { $match: { teamId, userId, archivedAt: { $exists: false } } },
          {
            $project: {
              'claudeCodePreviewContext.activeTurnStreamId': 1,
              'inputRequests.id': 1,
              'taskReport.id': 1,
              'taskReport.at': 1,
              'taskReport.status': 1,
              'workspace.state': 1,
              'workStop.state': 1,
            },
          },
        ],
        as: 'child',
      },
    },
    {
      $lookup: {
        from: taskReports().collectionName,
        localField: 'child.taskReport.id',
        foreignField: '_id',
        pipeline: [
          {
            $match: {
              teamId,
              userId,
              status: 'done',
              postedAt: { $exists: false },
              droppedAt: { $exists: false },
              quietAt: { $exists: false },
            },
          },
          { $project: { _id: 1 } },
        ],
        as: 'returning',
      },
    },
    {
      $match: {
        $or: [
          { 'child.claudeCodePreviewContext.activeTurnStreamId': { $exists: true } },
          { 'child.inputRequests.id': { $exists: true } },
          { 'child.taskReport.status': { $in: ['waiting', 'working', 'blocked', 'ready'] } },
          { 'child.workspace.state': 'preparing' },
          { 'child.workStop.state': 'requested' },
          { 'returning.0': { $exists: true } },
          { 'review.state': { $in: ['watching', 'reviewing', 'blocked'] } },
          { status: { $exists: false }, failedAt: { $exists: false } },
          { status: 'queued', $expr: { $lt: [{ $first: '$child.taskReport.at' }, '$createdAt'] } },
        ],
      },
    },
    { $unset: ['child', 'returning'] },
  ]
}

// Page by the immutable first request. A revision never moves the card across
// a cursor, and old questions stay reachable even when the last action changes.
export async function workPage(
  scope: Pick<WorkLink, 'userId' | 'teamId' | 'originId'>,
  before?: string,
) {
  const cursor = before
    ? await workLinks().findOne({ ...scope, _id: before }, { projection: { createdAt: 1 } })
    : null

  if (before && !cursor) return { page: [], active: [] }
  const [result] = await workLinks()
    .aggregate<{ page: CardLink[]; active?: CardLink[] }>([
      { $match: scope },
      { $sort: { sourceId: 1, targetId: 1, createdAt: -1, _id: -1 } },
      {
        $group: {
          _id: { sourceId: '$sourceId', targetId: '$targetId' },
          link: { $first: '$$ROOT' },
          anchorId: { $last: '$_id' },
          anchorAt: { $last: '$createdAt' },
          post: { $last: '$originMessageId' },
          questions: { $push: '$questionIds' },
          reviews: { $push: { $cond: ['$review', { id: '$_id', review: '$review' }, '$$REMOVE'] } },
        },
      },
      ...(cursor
        ? [
            {
              $match: {
                $or: [
                  { anchorAt: { $lt: cursor.createdAt } },
                  { anchorAt: cursor.createdAt, anchorId: { $lt: cursor._id } },
                ],
              },
            },
          ]
        : []),
      { $sort: { anchorAt: -1, anchorId: -1 } },
      {
        $replaceWith: {
          $mergeObjects: [
            '$link',
            {
              anchorAt: '$anchorAt',
              anchorId: '$anchorId',
              originMessageId: '$post',
              questionIds: {
                $reduce: {
                  input: '$questions',
                  initialValue: [],
                  in: { $setUnion: ['$$value', '$$this'] },
                },
              },
              reviewId: { $first: '$reviews.id' },
              previousReview: { $first: '$reviews.review' },
            },
          ],
        },
      },
      {
        $facet: {
          page: [{ $limit: pageSize + 1 }],
          ...(!cursor && { active: olderWork(scope.userId, scope.teamId) }),
        },
      },
    ])
    .toArray()
  const rows = result?.page ?? []
  const page = rows.slice(0, pageSize)

  return {
    page,
    active: result?.active ?? [],
    ...(rows.length > pageSize ? { next: page.at(-1)?.anchorId } : {}),
  }
}
