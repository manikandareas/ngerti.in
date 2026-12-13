import { db } from '@/lib/db'
import { tokenTeamFilter } from '@/lib/identity/token-team-scope'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { AgentMessageOrigin } from '@/lib/agent/message-origin'
import type { Collection, ObjectId } from 'mongodb'

import type { AgentConversation, ConversationPreviewAttachment } from './conversation-record'

// Legacy forceNew attachments name sessions the runtime never issued.
// Normalize them for every reader; the next prompt replaces the attachment.
export function liveAttachment(
  conversation: Pick<AgentConversation, 'claudeCodePreview'> | null | undefined,
): ConversationPreviewAttachment | null {
  const attachment = conversation?.claudeCodePreview

  return !attachment || attachment.forceNew ? null : attachment
}

export type AgentMessage = {
  _id?: ObjectId
  sessionId: string
  userId: string
  messageId: string
  index: number
  role: 'user' | 'assistant'
  parts: unknown[]
  excludedFromContext?: boolean
  /** Runtime-originated assistant turn with no synthetic user message. */
  turnOrigin?: 'autonomous'
  /** A user turn a surface generated for a plan approval, not typed text. */
  turnKind?: 'plan-approval'
  /** Observed runtime that produced this assistant message. Internal file provenance. */
  fileRuntimeId?: string
  // Where this specific message came in from, for messages that arrived over an
  // external bridge. Absent for messages typed in Ngertiin and for every message
  // written before this field existed — additive, so no migration.
  metadata?: MessageMetadata
  origin?: AgentMessageOrigin
  feedback?: AgentMessageFeedback
  createdAt: Date
  updatedAt: Date
}

// Viewer reaction to an assistant message. One feedback per message — a later
// vote (or the optional comment from the thumbs-down dialog) replaces it.
export type AgentMessageFeedback = {
  rating: 'up' | 'down'
  comment?: string
  userId: string
  updatedAt: Date
}

// Persistent agent event trail — first-class data alongside conversations and
// messages (no TTL). One document per event; `event` is a namespaced key
// ('sandbox.created', 'memory.updated', 'credentials.accessed', …) and
// domain-specific payload lives under `data`, so new event families need no
// schema change.
export type AgentEventDoc = {
  _id?: ObjectId
  conversationId: string
  event: string
  ts: Date
  replicaId: string
  userId?: string
  data?: Record<string, unknown>
}

const COLLECTION_NAME = 'agent_conversations'
const MESSAGE_COLLECTION_NAME = 'agent_messages'
const EVENT_COLLECTION_NAME = 'agent_events'

export const agentConversations = (): Collection<AgentConversation> =>
  db().collection<AgentConversation>(COLLECTION_NAME)

export const agentMessages = (): Collection<AgentMessage> =>
  db().collection<AgentMessage>(MESSAGE_COLLECTION_NAME)

export const agentEvents = (): Collection<AgentEventDoc> =>
  db().collection<AgentEventDoc>(EVENT_COLLECTION_NAME)

// Keep legacy user rows reachable, but scope conversation tokens strictly to their own team.
export function withTeamScope(
  base: Record<string, unknown>,
  teamId: string | undefined,
): Record<string, unknown> {
  const tokenTeam = tokenTeamFilter(teamId)

  if (tokenTeam !== undefined) return { ...base, teamId: tokenTeam }
  if (!teamId) return base

  return { ...base, $or: [{ teamId }, { teamId: { $exists: false } }] }
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export type {
  BackgroundWorkLoss,
  ConversationPreviewAttachment,
  ConversationPreviewContext,
  AgentConversation,
  AgentClientMeta,
  AgentCredentialAccess,
} from './conversation-record'
