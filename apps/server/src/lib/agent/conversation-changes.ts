// A team's conversation changes, pushed to its members' apps so a chat on screen
// catches up at once instead of on its next poll (#3523). Lossy by design: a
// client that reconnects revalidates what it shows.
import { errorMessage, logEvent } from '@/lib/observability'

import { generalAccessOf, isParticipant } from './db/access'
import { agentConversations } from './db/shared'

import type { AgentConversation } from './db/shared'
import type { ChangeStream, ChangeStreamDocument } from 'mongodb'

/** What decides who hears of a change, read from the conversation as it is now. */
export type ChangedConversation = Pick<
  AgentConversation,
  'sessionId' | 'teamId' | 'userId' | 'generalAccess' | 'kind' | 'participantIds'
> & { transcriptUpdatedAt?: Date }

/** What a viewer hears: which conversation changed, never what it says. */
export type ConversationChange = { sessionId: string; revision: string }

/** A member's membership is checked again at least this often, so a removed member stops hearing. */
export const MEMBERSHIP_RECHECK_MS = 30_000
const changeQueueBytes = 16 * 1024

/**
 * Whether `viewerId`, a member of `teamId`, may hear that the conversation changed: the
 * same rule as reading it (readsConversation), from its grants at the time of the change.
 */
export function seesChange(conversation: ChangedConversation, teamId: string, viewerId: string) {
  if (conversation.teamId !== teamId) return false

  return (
    conversation.userId === viewerId ||
    isParticipant(conversation, viewerId) ||
    generalAccessOf(conversation) !== 'none'
  )
}

// What a chat on screen shows: its messages, title, members and faces (channelRevision).
const WATCHED = [
  'transcriptUpdatedAt',
  'messageCount',
  'title',
  'agentSessionIds',
  'faces',
  'timelineEvents',
]

type Listener = (conversation: ChangedConversation) => void
type Subscription = { listener: Listener; unavailable: () => void }

const listeners = new Map<string, Set<Subscription>>()
let stream: ChangeStream<AgentConversation> | null = null
let failures = 0

function watch() {
  if (stream || listeners.size === 0) return
  const opened = agentConversations().watch<
    AgentConversation,
    ChangeStreamDocument<AgentConversation>
  >(
    [
      {
        $match: {
          $or: [
            { operationType: 'insert' },
            ...WATCHED.map((field) => ({
              [`updateDescription.updatedFields.${field}`]: { $exists: true },
            })),
          ],
        },
      },
      {
        $project: Object.fromEntries(
          [
            'sessionId',
            'teamId',
            'userId',
            'generalAccess',
            'kind',
            'participantIds',
            'transcriptUpdatedAt',
          ].map((field) => [`fullDocument.${field}`, 1]),
        ),
      },
    ],
    { fullDocument: 'updateLookup' },
  )

  stream = opened
  opened.on('change', (event) => {
    const conversation = 'fullDocument' in event ? event.fullDocument : undefined

    if (!conversation?.teamId) return
    for (const subscription of listeners.get(conversation.teamId) ?? [])
      subscription.listener(conversation)
  })
  opened.on('change', () => {
    failures = 0
  })
  opened.on('error', (error) => {
    if (stream !== opened) return
    stream = null
    void opened.close().catch(() => undefined)
    // Once per run of failures: a MongoDB that isn't a replica set fails every time.
    if (failures === 0)
      logEvent('warn', 'agent.conversation_changes.stream_failed', { error: errorMessage(error) })
    failures += 1
    // End the SSE readers when their source fails so clients resume polling.
    for (const team of [...listeners.values()])
      for (const subscription of [...team]) subscription.unavailable()
    if (listeners.size > 0) setTimeout(watch, Math.min(60_000, 1_000 * 2 ** (failures - 1))).unref()
  })
}

/** Hears every change to a team's conversations; one change stream serves every listener. */
export function onConversationChange(teamId: string, listener: Listener, unavailable: () => void): () => void {
  const team = listeners.get(teamId) ?? new Set<Subscription>()
  const subscription = { listener, unavailable }

  team.add(subscription)
  listeners.set(teamId, team)
  watch()

  return () => {
    team.delete(subscription)
    if (team.size === 0) listeners.delete(teamId)
    if (listeners.size === 0 && stream) {
      const closing = stream
      stream = null
      void closing.close().catch(() => undefined)
    }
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
        unsubscribe = subscribe(teamId, (conversation) => {
          if (closed || !seesChange(conversation, teamId, viewerId)) return
          const change: ConversationChange = {
            sessionId: conversation.sessionId,
            revision: conversation.transcriptUpdatedAt?.toISOString() ?? '',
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
        }, end)
        if (closed) unsubscribe()
      },
      cancel: stop,
    },
    new ByteLengthQueuingStrategy({ highWaterMark: changeQueueBytes }),
  )
}
