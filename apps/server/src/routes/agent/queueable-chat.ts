import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { AppError } from '@/lib/errors'

import { decisionReplyOf } from './decision-reply'

import type { AgentChatBody } from './types'
import type { AgentConversation, AgentCredentialAccess } from '@/lib/agent/db'
import type { PendingUserMessage, QueuedChatTurn } from '@/lib/agent/pending-message-types'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { UIMessage } from 'ai'
import type { Context } from 'hono'

// A queued id is shown to everyone in the conversation and removed by value.
const QUEUED_ID = /^[\w-]{1,128}$/
// What a direct send can store: its message becomes one Mongo document, capped
// at 16 MB. A waiting message (inline photos included) sits in Redis until then.
const MAX_QUEUED_MESSAGE_CHARS = 12_000_000

export type QueueableChat = {
  body: AgentChatBody
  conversation: AgentConversation | null
  runOwnerUserId: string
  userId: string
  streamId: string
  readOnlyResume: boolean
  clientView: UIMessage[]
  snapshot: SessionExecutionState | undefined
  context: Omit<QueuedChatTurn, 'streamId' | 'message' | 'credentialAccess'>
  credentialAccess: AgentCredentialAccess | undefined
  /** Its Box is offline and resuming: the message waits in the queue for it. */
  runtimeOffline?: boolean
}

/** The per-turn desktop context a queued send runs with later. */
export function queuedChatContext(
  c: Context,
  locale: string,
  body: Pick<AgentChatBody, 'clientCapabilities' | 'decisionReplyTo'>,
  kubeContext: string | undefined,
): QueueableChat['context'] {
  const diagramId = c.req.header('X-Atlas-Diagram-Id')?.trim()
  const capabilities = body.clientCapabilities
  const decisionReplyTo = decisionReplyOf(body)

  return {
    locale,
    localTools: capabilities?.localTools === true,
    ...(capabilities?.secretCard === true ? { secretCard: true } : {}),
    ...(decisionReplyTo ? { decisionReplyTo } : {}),
    currentUrl:
      c.req.header('X-Atlas-Url') ?? c.req.header('referer') ?? c.req.header('origin') ?? null,
    ...(kubeContext ? { kubeContext } : {}),
    ...(diagramId ? { diagramId } : {}),
  }
}

export function messageText(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
    .join('\n\n')
}

/** A new message, not a continuation or a reply. */
export function freshSend({
  body,
  ...args
}: Pick<QueueableChat, 'body' | 'readOnlyResume' | 'clientView'>): boolean {
  return (
    !args.readOnlyResume &&
    !body.resume &&
    !body.resumeReason &&
    !body.continueAfterInterruption &&
    args.clientView.at(-1)?.role === 'user'
  )
}

/** Refuses a message the queue cannot store or name. */
export function assertQueueable(message: UIMessage): void {
  if (!QUEUED_ID.test(message.id))
    throw new AppError(400, 'invalid_request', 'A message id may use letters, digits, - and _')
  if (JSON.stringify(message).length > MAX_QUEUED_MESSAGE_CHARS)
    throw new AppError(413, 'message_too_large', 'This message is too large to send')
}

/** The send as it waits, with the context and stream its sender's device sent it with. */
export function queuedChatItem(
  args: Pick<QueueableChat, 'userId' | 'streamId' | 'context' | 'credentialAccess'>,
  message: UIMessage,
): PendingUserMessage {
  return {
    ...buildPendingUserMessage({
      renderedText: messageText(message),
      source: 'app',
      actorUserId: args.userId,
      metadata: parseMessageMetadata(message.metadata),
    }),
    id: message.id,
    chat: {
      ...args.context,
      streamId: args.streamId,
      message,
      ...(args.credentialAccess ? { credentialAccess: args.credentialAccess } : {}),
    },
  }
}
