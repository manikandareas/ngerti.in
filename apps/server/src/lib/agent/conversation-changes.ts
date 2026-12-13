// A team's conversation changes, pushed to its members' apps so a chat on screen
// catches up at once instead of on its next poll (#3523). Lossy by design: a
// client that reconnects revalidates what it shows.
import { db } from '@/lib/db'
import { errorMessage, logEvent } from '@/lib/observability'

import { generalAccessOf, isParticipant } from './db/access'
import { agentConversations } from './db/shared'

import type { AgentConversation } from './db/shared'
import type { ChangeStream, ChangeStreamDocument } from 'mongodb'

/** What decides who hears of a change, read from the conversation as it is now. */
export type ChangedConversation = Pick<
  AgentConversation,
  'sessionId' | 'teamId' | 'userId' | 'generalAccess' | 'kind' | 'participantIds' | 'chiefPrivate'
> & { transcriptUpdatedAt?: Date; workspaceChanged?: boolean; listingChanged?: boolean }

export type ChangedProjectRegistry = { projectRegistry: true; teamId: string; ownerId: string }
export type ChangedBoardResource = {
  boardChanged: true
  teamId: string
  boardId: string
  cardId?: string
  /** Set for private boards so only the board owner hears of the change. */
  ownerId?: string
}
type ChangedAgentResource = ChangedConversation | ChangedProjectRegistry | ChangedBoardResource

/** What a viewer hears: which conversation, project registry, or board changed. */
export type ConversationChange =
  | { sessionId: string; revision: string; workspaceChanged?: true; listingChanged?: true }
  | { projectRegistry: true }
  | { boardChanged: true; boardId: string; cardId?: string }

/** A member's membership is checked again at least this often, so a removed member stops hearing. */
export const MEMBERSHIP_RECHECK_MS = 30_000
const changeQueueBytes = 16 * 1024

/**
 * Whether `viewerId`, a member of `teamId`, may hear that the conversation changed: the
 * same rule as reading it (readsConversation), from its grants at the time of the change.
 */
export function seesChange(conversation: ChangedConversation, teamId: string, viewerId: string) {
  if (conversation.teamId !== teamId) return false
  if (conversation.chiefPrivate) return conversation.userId === viewerId

  return (
    conversation.userId === viewerId ||
    isParticipant(conversation, viewerId) ||
    generalAccessOf(conversation) !== 'none'
  )
}

// Mongo's updateDescription has literal dotted field names. Match both root
// and nested keys, including unset fields, instead of treating them as paths.
const workspaceFields = /^(workspace|projectOrganization|archivedAt|runtimeId|title)(\.|$)/
// The unread counter is committed separately from the transcript. Prompt and watch updates
// may have no transcript change at all. Emit an invalidation, never their content.
const listingFields =
  /^(activitySeq|inputRequests|linkedResources|readSeq|memberReadSeq|providerConnectionId|messageCount)(\.|$)/
const watchedFields =
  /^(transcriptUpdatedAt|messageCount|title|agentSessionIds|faces|timelineEvents|workspace|projectOrganization|archivedAt|runtimeId)(\.|$)/

type Listener = (resource: ChangedAgentResource) => void
type Subscription = { listener: Listener; unavailable: () => void }

const listeners = new Map<string, Set<Subscription>>()
let stream: ChangeStream<AgentConversation> | null = null
let projectStream: ChangeStream<ChangedProjectRegistry> | null = null
let boardCardStream: ChangeStream | null = null
let boardCommentStream: ChangeStream | null = null
let failures = 0

type CachedBoardVisibility = { visibility: 'team' | 'private'; ownerId: string; expiresAt: number }
const boardVisibilityCache = new Map<string, CachedBoardVisibility>()
const BOARD_VISIBILITY_TTL_MS = 60_000

async function resolveBoardAudience(boardId: string): Promise<string | undefined | null> {
  const now = Date.now()
  const cached = boardVisibilityCache.get(boardId)

  if (cached && cached.expiresAt > now) {
    return cached.visibility === 'private' ? cached.ownerId : undefined
  }
  const board = await db()
    .collection<{ _id: string; visibility: 'team' | 'private'; ownerId: string }>(
      'agent_workspace_boards',
    )
    .findOne({ _id: boardId }, { projection: { visibility: 1, ownerId: 1 } })
    .catch(() => null)

  if (!board) return null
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
        { $project: { 'fullDocument._id': 1, 'fullDocument.teamId': 1, 'fullDocument.boardId': 1 } },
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
    void resolveBoardAudience(boardId).then((ownerId) => {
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

type StreamDeps = {
  teamId: string
  viewerId: string
  subscribe: (teamId: string, listener: Listener, unavailable: () => void) => () => void
  isMember: () => Promise<boolean>
  heartbeatMs: number
  now?: () => number
}

/**
 * The SSE body for one member: a `data:` line per change they may read, a comment as a
 * heartbeat. It ends once they are no longer a member, checked at least every 30 s.
 */
export function conversationChangesBody({
  teamId,
  viewerId,
  subscribe,
  isMember,
  heartbeatMs,
  now = Date.now,
}: StreamDeps): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let unsubscribe: (() => void) | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let closed = false
  let checkedAt = now()
  let checkingMembership = false
  const pending: Uint8Array[] = []
  let pendingBytes = 0

  const stop = () => {
    if (closed) return
    closed = true
    pending.length = 0
    unsubscribe?.()
    clearInterval(timer)
  }

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const end = () => {
          if (closed) return
          stop()
          controller.close()
        }
        const send = (frame: Uint8Array) => {
          if (closed) return
          // Reconnection makes the client revalidate after dropped notifications.
          if ((controller.desiredSize ?? 0) < frame.byteLength) {
            end()

            return
          }
          try {
            controller.enqueue(frame)
          } catch {
            stop()
          }
        }
        const checkDue = () => now() - checkedAt >= MEMBERSHIP_RECHECK_MS
        const recheckMembership = () => {
          if (closed || !checkDue()) return
          if (checkingMembership) {
            end()

            return
          }
          checkingMembership = true
          checkedAt = now()
          void Promise.resolve()
            .then(isMember)
            .then((member) => {
              if (closed) return
              if (!member || checkDue()) {
                end()

                return
              }
              checkingMembership = false
              for (const frame of pending) send(frame)
              pending.length = 0
              pendingBytes = 0
            }, end)
        }

        send(encoder.encode(': ready\n\n'))
        const heartbeat = encoder.encode(': heartbeat\n\n')

        timer = setInterval(() => {
          recheckMembership()
          send(heartbeat)
        }, heartbeatMs)
        unsubscribe = subscribe(
          teamId,
          (resource) => {
            if (closed) return
            let change: ConversationChange

            if ('projectRegistry' in resource) {
              if (resource.teamId !== teamId || resource.ownerId !== viewerId) return
              change = { projectRegistry: true }
            } else if ('boardChanged' in resource) {
              if (resource.teamId !== teamId) return
              if (resource.ownerId && resource.ownerId !== viewerId) return
              change = {
                boardChanged: true,
                boardId: resource.boardId,
                ...(resource.cardId ? { cardId: resource.cardId } : {}),
              }
            } else {
              if (!seesChange(resource, teamId, viewerId)) return
              change = {
                sessionId: resource.sessionId,
                revision: resource.transcriptUpdatedAt?.toISOString() ?? '',
                ...(resource.listingChanged &&
                (resource.userId === viewerId || isParticipant(resource, viewerId))
                  ? { listingChanged: true }
                  : {}),
                ...(resource.workspaceChanged && resource.userId === viewerId
                  ? { workspaceChanged: true }
                  : {}),
              }
            }
            const frame = encoder.encode(`data: ${JSON.stringify(change)}\n\n`)

            if (!checkingMembership && !checkDue()) {
              send(frame)

              return
            }
            if (pendingBytes + frame.byteLength > changeQueueBytes) {
              end()

              return
            }
            pending.push(frame)
            pendingBytes += frame.byteLength
            recheckMembership()
          },
          end,
        )
        if (closed) unsubscribe()
      },
      cancel: stop,
    },
    new ByteLengthQueuingStrategy({ highWaterMark: changeQueueBytes }),
  )
}
