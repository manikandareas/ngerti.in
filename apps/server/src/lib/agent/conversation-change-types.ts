import { generalAccessOf, isParticipant } from './db/access'
import type { AgentConversation } from './db/shared'

/** What decides who hears of a change, read from the conversation as it is now. */
export type ChangedConversation = Pick<
  AgentConversation,
  'sessionId' | 'teamId' | 'userId' | 'generalAccess' | 'kind' | 'participantIds' | 'chiefPrivate'
> & {
  transcriptUpdatedAt?: Date
  workspaceChanged?: boolean
  listingChanged?: boolean
  workOnly?: boolean
  listingOnly?: boolean
}

export type ChangedProjectRegistry = { projectRegistry: true; teamId: string; ownerId: string }
export type ChangedBoardResource = {
  boardChanged: true
  teamId: string
  boardId: string
  cardId?: string
  /** Set for private boards so only the board owner hears of the change. */
  ownerId?: string
}
/** Ephemeral owner-only public DM draft. Never write this to a transcript or revision. */
export type ReplyPreview = { botId: string; id: string; text: string; posted?: true }
export type PrivateReplyChange = {
  teamId: string
  ownerId: string
  sessionId: string
  replyPreview: ReplyPreview
}
export type ChangedAgentResource =
  ChangedConversation | ChangedProjectRegistry | ChangedBoardResource | PrivateReplyChange

/** What a viewer hears: which conversation, project registry, or board changed. */
export type ConversationChange =
  | Pick<PrivateReplyChange, 'sessionId' | 'replyPreview'>
  | {
      sessionId: string
      revision: string
      workspaceChanged?: true
      listingChanged?: true
      workOnly?: true
      listingOnly?: true
    }
  | { projectRegistry: true }
  | { boardChanged: true; boardId: string; cardId?: string }

/** A member's membership is checked again at least this often, so a removed member stops hearing. */
export const MEMBERSHIP_RECHECK_MS = 30_000
export const changeQueueBytes = 16 * 1024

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
export const workspaceFields = /^(workspace|projectOrganization|archivedAt|runtimeId)(\.|$)/
// The unread counter is committed separately from the transcript. Prompt and watch updates
// may have no transcript change at all. Emit an invalidation, never their content.
export const readMarkers = /^(activitySeq|readSeq|memberReadSeq)(\.|$)/
export const listingFields =
  /^(title|activitySeq|inputRequests|linkedResources|readSeq|memberReadSeq|providerConnectionId|messageCount)(\.|$)/
export const watchedFields =
  /^(workUpdatedAt|workStop|taskReport|delegation|claudeCodePreviewContext\.activeTurnStreamId|transcriptUpdatedAt|messageCount|title|agentSessionIds|faces|timelineEvents|workspace|projectOrganization|archivedAt|runtimeId)(\.|$)/

export type Listener = (resource: ChangedAgentResource) => void
export type Subscription = { listener: Listener; unavailable: () => void }
