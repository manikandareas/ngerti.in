import { isCloud } from '@/lib/instance/cloud'
import { db } from '@/lib/db'
import { errorMessage, logEvent } from '@/lib/observability'
import { agentConversations } from './db/shared'
import type { AgentConversation } from './db/shared'
import type { ChangeStream, ChangeStreamDocument } from 'mongodb'

import {
  watchedFields,
  listingFields,
  workspaceFields,
  readMarkers,
} from './conversation-change-types'

import type {
  Subscription,
  ChangedProjectRegistry,
  ChangedAgentResource,
  ChangedBoardResource,
  Listener,
} from './conversation-change-types'

const listeners = new Map<string, Set<Subscription>>()
let stream: ChangeStream<AgentConversation> | null = null
let projectStream: ChangeStream<ChangedProjectRegistry> | null = null
let boardCardStream: ChangeStream | null = null
let boardCommentStream: ChangeStream | null = null
let failures = 0

type CachedBoardVisibility = { visibility: 'team' | 'private'; ownerId: string; expiresAt: number }
const boardVisibilityCache = new Map<string, CachedBoardVisibility>()
const BOARD_VISIBILITY_TTL_MS = 60_000

async function resolveBoardAudience(teamId: string, boardId: string): Promise<string | undefined | null> {
  const now = Date.now()
  const cached = isCloud() ? undefined : boardVisibilityCache.get(boardId)

  if (cached && cached.expiresAt > now) {
    return cached.visibility === 'private' ? cached.ownerId : undefined
  }
  const board = await db()
    .collection<{ _id: string; teamId: string; visibility: 'team' | 'private'; ownerId: string }>(
      'agent_workspace_boards',
    )
    .findOne({ _id: boardId, ...(isCloud() ? { teamId } : {}) }, { projection: { visibility: 1, ownerId: 1 } })
    .catch(() => null)

  if (!board) return null
  if (isCloud()) return board.visibility === 'private' ? board.ownerId : undefined
  if (boardVisibilityCache.size > 500) boardVisibilityCache.clear()
  boardVisibilityCache.set(boardId, {
    visibility: board.visibility,
    ownerId: board.ownerId,
    expiresAt: now + BOARD_VISIBILITY_TTL_MS,
  })

  return board.visibility === 'private' ? board.ownerId : undefined
}

function dispatchResource(event: ChangedAgentResource) {
  if (!event.teamId) return
  for (const subscription of listeners.get(event.teamId) ?? []) subscription.listener(event)
}

/** Publish a board mutation immediately to local SSE listeners (also covers deletes). */
export function publishBoardChange(event: ChangedBoardResource) {
  dispatchResource(event)
}

// The final transcript write can precede the release of the active-run lease.
// Read the current audience before notifying this replica's connected viewers.
export async function publishRunRelease(userId: string, sessionId: string) {
  if (!listeners.size) return
  const conversation = await agentConversations().findOne(
    { userId, sessionId },
    {
      projection: {
        sessionId: 1,
        teamId: 1,
        userId: 1,
        generalAccess: 1,
        chiefPrivate: 1,
        kind: 1,
        participantIds: 1,
        transcriptUpdatedAt: 1,
      },
    },
  )

  if (conversation) dispatchResource({ ...conversation, listingChanged: true })
}

function closeStreams() {
  const closing = stream
  const closingProjects = projectStream
  const closingBoardCards = boardCardStream
  const closingBoardComments = boardCommentStream

  stream = null
  projectStream = null
  boardCardStream = null
  boardCommentStream = null
  void closing?.close().catch(() => undefined)
  void closingProjects?.close().catch(() => undefined)
  void closingBoardCards?.close().catch(() => undefined)
  void closingBoardComments?.close().catch(() => undefined)
}

function watch() {
  if (stream || projectStream || listeners.size === 0) return
  const opened = agentConversations().watch<
    AgentConversation,
    ChangeStreamDocument<AgentConversation>
  >(
    [
      {
        $set: {
          changedKeys: {
            $concatArrays: [
              {
                $map: {
                  input: { $objectToArray: { $ifNull: ['$updateDescription.updatedFields', {}] } },
                  as: 'field',
                  in: '$$field.k',
                },
              },
              { $ifNull: ['$updateDescription.removedFields', []] },
            ],
          },
        },
      },
      {
        $match: {
          $or: [
            { operationType: { $in: ['insert', 'replace'] } },
            { changedKeys: { $in: [watchedFields, listingFields] } },
          ],
        },
      },
      {
        $project: {
          changedKeys: 1,
          operationType: 1,
          ...Object.fromEntries(
            [
              'sessionId',
              'teamId',
              'userId',
              'generalAccess',
              'chiefPrivate',
              'kind',
              'participantIds',
              'transcriptUpdatedAt',
            ].map((field) => [`fullDocument.${field}`, 1]),
          ),
        },
      },
    ],
    { fullDocument: 'updateLookup' },
  )
  const projects = db()
    .collection<ChangedProjectRegistry>('agent_projects')
    .watch(
      [
        { $match: { operationType: { $in: ['insert', 'update', 'replace'] } } },
        { $project: { 'fullDocument.teamId': 1, 'fullDocument.ownerId': 1 } },
      ],
      { fullDocument: 'updateLookup' },
    )
  const boardCards = db()
    .collection<{ _id: string; teamId: string; boardId: string }>('agent_workspace_board')
    .watch(
      [
        { $match: { operationType: { $in: ['insert', 'update', 'replace'] } } },
        {
          $project: { 'fullDocument._id': 1, 'fullDocument.teamId': 1, 'fullDocument.boardId': 1 },
        },
      ],
      { fullDocument: 'updateLookup' },
    )
  const boardComments = db()
    .collection<{ teamId: string; boardId: string; cardId: string }>(
      'agent_workspace_board_comments',
    )
    .watch(
      [
        { $match: { operationType: { $in: ['insert', 'update', 'replace'] } } },
        {
          $project: {
            'fullDocument.teamId': 1,
            'fullDocument.boardId': 1,
            'fullDocument.cardId': 1,
          },
        },
      ],
      { fullDocument: 'updateLookup' },
    )

  stream = opened
  projectStream = projects
  boardCardStream = boardCards
  boardCommentStream = boardComments
  const publish = dispatchResource

  opened.on('change', (event) => {
    const conversation = 'fullDocument' in event ? event.fullDocument : undefined

    if (!conversation?.teamId) return
    const keys = (event as typeof event & { changedKeys?: string[] }).changedKeys ?? []

    publish({
      ...conversation,
      workOnly: keys.length === 1 && keys[0] === 'workUpdatedAt',
      listingOnly: keys.length > 0 && keys.every((key) => readMarkers.test(key)),
      listingChanged: keys.some((key) => listingFields.test(key)),
      workspaceChanged:
        event.operationType === 'insert' ||
        event.operationType === 'replace' ||
        keys.some((key) => workspaceFields.test(key)),
    })
    failures = 0
  })
  projects.on('change', (event) => {
    const project = 'fullDocument' in event ? event.fullDocument : undefined

    if (!project?.teamId || !project.ownerId) return
    publish({ projectRegistry: true, teamId: project.teamId, ownerId: project.ownerId })
    failures = 0
  })
  const emitBoardFromStream = (teamId: string, boardId: string, cardId?: string) => {
    void resolveBoardAudience(teamId, boardId).then((ownerId) => {
      if (ownerId === null) return
      publish({
        boardChanged: true,
        teamId,
        boardId,
        ...(cardId ? { cardId } : {}),
        ...(ownerId ? { ownerId } : {}),
      })
    })
    failures = 0
  }

  boardCards.on('change', (event) => {
    const doc = 'fullDocument' in event ? event.fullDocument : undefined

    if (!doc?.teamId || !doc.boardId) return
    emitBoardFromStream(doc.teamId, doc.boardId, doc._id)
  })
  boardComments.on('change', (event) => {
    const doc = 'fullDocument' in event ? event.fullDocument : undefined

    if (!doc?.teamId || !doc.boardId) return
    emitBoardFromStream(doc.teamId, doc.boardId, doc.cardId)
  })
  const fail = (error: unknown) => {
    if (
      stream !== opened ||
      projectStream !== projects ||
      boardCardStream !== boardCards ||
      boardCommentStream !== boardComments
    )
      return
    closeStreams()
    // A failed source ends the readers; clients revalidate and fall back to polling.
    if (failures === 0)
      logEvent('warn', 'agent.conversation_changes.stream_failed', { error: errorMessage(error) })
    failures += 1
    for (const team of [...listeners.values()])
      for (const subscription of [...team]) subscription.unavailable()
    if (listeners.size > 0) setTimeout(watch, Math.min(60_000, 1_000 * 2 ** (failures - 1))).unref()
  }

  opened.on('error', fail)
  projects.on('error', fail)
  boardCards.on('error', fail)
  boardComments.on('error', fail)
}

/** Hears every change to a team's conversations; one change stream serves every listener. */
export function onConversationChange(
  teamId: string,
  listener: Listener,
  unavailable: () => void,
): () => void {
  const team = listeners.get(teamId) ?? new Set<Subscription>()
  const subscription = { listener, unavailable }

  team.add(subscription)
  listeners.set(teamId, team)
  watch()

  return () => {
    team.delete(subscription)
    if (team.size === 0) listeners.delete(teamId)
    if (listeners.size === 0) closeStreams()
  }
}
