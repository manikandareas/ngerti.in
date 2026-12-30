import type { ConversationTriggerRun } from './conversation-trigger-run'
import type { InputRequest } from './db/pending-decision'
import type { AgentCredentialAccess } from './db/shared'
import type { MessageMetadata } from './message-metadata'
import type { UIMessage } from 'ai'

/** An app send the backend queued. It runs later as its sender's own chat turn,
 *  on the stream the sender's device opened, so only that device runs its tools. */
export type QueuedChatTurn = {
  streamId: string
  message: UIMessage
  locale: string
  localTools: boolean
  /** The sender's client draws the secure input card. */
  secretCard?: boolean
  /** The question this message answers, resolved when the queued turn is admitted. */
  decisionReplyTo?: string
  kubeContext?: string
  diagramId?: string
  currentUrl?: string | null
  credentialAccess?: AgentCredentialAccess
}

export type PendingUserMessage = {
  id: string
  /** Execution principal this instruction is allowed to steer. */
  actorUserId?: string
  /** Never redirect an already queued message to a new host or payer. */
  placementRevision?: string
  trigger?: import('./conversation-trigger-run').ConversationTriggerRun
  metadata?: MessageMetadata
  /** Fully rendered for the model by the bridge that received it, so draining
   *  never has to know which channel the message came from. */
  renderedText: string
  /** Revalidate an external wake when it reaches the front of a held queue. */
  projectOccurrence?: string
  resourceWatch?: { resourceId: string; digest: string }
  /** The verified private chat for a Bot's first turn. There is no channel post to read yet. */
  introductionChannelId?: string
  source: string
  receivedAt: string
  /** Set for an app send: the turn it starts is a chat turn, never folded into another. */
  chat?: QueuedChatTurn
  /** Times a turn took this message and could not run it. */
  attempts?: number
  /** A runtime that kept refusing it: no replica tries again before this time. */
  retryAfter?: string
  /** When a turn first found its computer offline or failed to start; reported once that outlasts the grace. */
  offlineSince?: string
  /** Private execution instructions. The transcript stores the owner's request. */
  workBrief?: string
  /** A result turn may post only to this originating chat. */
  taskResult?: { reportId: string; channelId: string }
  websiteReply?: { requestId: string; channelId: string }
  /** Reopen the question if its answer never runs. */
  answers?: InputRequest
  briefingAnswer?: import('./proactive-replies').BriefingRequest
}

// A resource wake-up is only "<event> on <PR>"; the session reads the PR itself.
// One identical to a parked wake-up adds nothing, so it takes no slot. Distinct
// events keep one each, and the parked one keeps its acknowledged id. An app
// message keeps its client id, so a resent copy of one already waiting is the same.
export function wakeUpKey(message: PendingUserMessage): string {
  if (message.projectOccurrence || message.source === 'app' || message.source === 'agent.thread')
    return `${message.source} ${message.id}`
  const url = message.source === 'agent.resource' ? message.metadata?.resourceUrl : undefined

  return url ? `${url} ${message.renderedText}` : ''
}

// Answered in the transcript, so any turn can take them. A channel message
// (Slack, Lark, Discord) is answered in its channel by the handler that got it.
export const TRANSCRIPT_SOURCES = ['agent.thread', 'agent.resource', 'mcp', 'app'] as const

// The queue owner's own messages may predate actor stamping.
export function parkedFor(userId: string, actorUserId: string, sources?: readonly string[]) {
  return (message: PendingUserMessage) =>
    (message.actorUserId === actorUserId || (!message.actorUserId && actorUserId === userId)) &&
    (!sources || sources.includes(message.source))
}

export type ConversationTurn = {
  userId: string
  teamId: string
  targetSessionId: string
  messageId: string
  locale: string
  /** The Trigger fire this turn answers, when it came from one. */
  trigger?: ConversationTriggerRun
  /** The member whose schedule initiated the work, even on a teammate's older Task. */
  triggerOwnerId?: string
  /** Optional ProviderConnection ID rechecked before dispatching this turn. */
  providerConnectionId?: string
  projectOccurrence?: string
  resourceWatch?: NonNullable<PendingUserMessage['resourceWatch']>
  introductionChannelId?: string
  workBrief?: string
  taskResult?: NonNullable<PendingUserMessage['taskResult']>
  websiteReply?: NonNullable<PendingUserMessage['websiteReply']>
  /** Persist before attempting delivery. A ready turn can be claimed immediately. */
  persistBeforeStart?: boolean
  queueOnly?: boolean
  /** The question this message answers, when it carries a person's answer to one. */
  answers?: NonNullable<PendingUserMessage['answers']>
  briefingAnswer?: NonNullable<PendingUserMessage['briefingAnswer']>
}

export type DeliveredTo = Pick<ConversationTurn, 'userId' | 'teamId' | 'targetSessionId'> & {
  locale?: string
}
