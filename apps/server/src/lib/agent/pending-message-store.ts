import { randomUUID } from 'node:crypto'
import type { MessageMetadata } from './message-metadata'
import type { Redis } from 'ioredis'
import { withRedis } from '@/lib/redis'
import type { PendingUserMessage } from './pending-message-types'

// A queue has no size cap and no expiry: an accepted message waits until it runs,
// or until its sender is told why it will not.
const PENDING_TEXT_CHARS = 4_000

export function pendingKey(userId: string, sessionId: string): string {
  return `atlas:agentrun-pending:${userId}:${sessionId}`
}

// The sessions a queue was stored for, so finding queues never walks the keyspace.
export const QUEUED_SESSIONS_KEY = 'atlas:agentrun-pending-sessions'

// Never fall back here on Redis errors: another replica may own the run.
export const localQueues = new Map<string, PendingUserMessage[]>()

// withRedis already swallows operation failures, but a client that is missing
// or misbehaving throws before it gets that far. Losing the user's message —
// or failing the bridge handler carrying it — is the one outcome this module
// exists to prevent, so every Redis attempt degrades to null instead.
export async function tryRedis<T>(op: (client: Redis) => Promise<T>): Promise<T | null> {
  try {
    return await withRedis(op)
  } catch {
    return null
  }
}

/** A session's entry in QUEUED_SESSIONS_KEY, written with its queue. */
export function queuedSession(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`
}

export function buildPendingUserMessage(args: {
  renderedText: string
  source: string
  actorUserId?: string
  metadata?: MessageMetadata
}): PendingUserMessage {
  return {
    id: randomUUID(),
    renderedText: args.renderedText.slice(0, PENDING_TEXT_CHARS),
    source: args.source,
    ...(args.metadata ? { metadata: args.metadata } : {}),
    ...(args.actorUserId ? { actorUserId: args.actorUserId } : {}),
    receivedAt: new Date().toISOString(),
  }
}

/** False when the message could not be parked anywhere — the caller must not
 *  report it as queued. */
