import type { AgentCredentialAccess } from './agent-credential-types.ts'
import type { AgentInputRequest } from './agent-input-request.ts'
import type { ChannelFace, AgentConversationPerson } from './conversation-people.ts'
import type { AgentTokenUsageSummary } from './conversation-usage.ts'
import type { AgentChannelPost, AgentMessageMention, AgentMessageReply } from './mention-types.ts'
import type { SessionResource } from './session-resource-types'
import type { AgentProvider } from '../types/runtime.ts'

export type { AgentMessageMention, AgentMessageReply, ChannelMention } from './mention-types.ts'
export type { AgentInputRequest }

export type AgentConversation = {
  taskMode?: 'flow' | 'code'
  projectRecoveryId?: string
  projectHistory?: {
    operationId: string
    mode: 'conversation' | 'files' | 'restart' | 'fresh'
    turns: number
    changedAt: string
  }
  isChiefOfStaff?: boolean
  managedOffer?: import('./proactive').ProactiveSettings['managedOffer']
  /** Answered questions whose agent has not run the answer yet, with the line their card shows. */
  waitingAnswers?: { requestId: string; note: string }[]
  /** A channel: a place where people and agents talk. It runs no agent of its own. */
  kind?: 'channel'
  /** Started as a group chat: never a Bot's 1:1 chat, even with one Bot in it. */
  group?: true
  faces?: ChannelFace[]
  /** A channel's agents, as their session ids. */
  agentSessionIds?: string[]
  leadAgentSessionId?: string
  runtimeState?: import('../lib/runtimeExecution').RuntimeExecution
  linkedResources?: SessionResource[]
  sessionId: string
  teamId?: string
  title: string
  /** Picked bot avatar, e.g. `05-rembrandt`. Absent: the one its sessionId selects. */
  avatar?: string
  /** The tint a Bot's face sits on, e.g. `sky`. Absent: none. */
  avatarBackground?: string
  /** A Bot's current standing instructions, in full. */
  instructions?: string
  firstMessage: string
  messageCount: number
  tokenUsage?: AgentTokenUsageSummary
  /** Stable, server-normalized creation origin plus any linked Slack surface. */
  activitySource?: AgentConversationActivitySource
  /** Present when a trigger fired this conversation. Such conversations are a
   *  Trigger's run history and never appear in Chats. */
  triggerRun?: AgentConversationTriggerRun
  isOwner?: boolean
  readOnly?: boolean
  /** The owner: may change the runtime and credentials. */
  canManage?: boolean
  /** A Task participant may archive it for themselves. */
  canArchive?: boolean
  owner?: AgentConversationPerson
  credentialAccess?: AgentCredentialAccess
  /** A Task under a Bot: the conversation whose credentials and computers it uses. */
  credentialSource?: { sessionId: string }
  transcriptUpdatedAt?: string
  createdAt: string
  lastActiveAt: string
  /** Owner-set archive marker; conversation stays intact and listable. */
  archivedAt?: string
  projectBot?: { sessionId: string }
  /** The conversation that opened this one as a thread; the sidebar nests it there. */
  parentSessionId?: string
  delegation?: { flow?: boolean }
  workspace?: {
    kind: 'folder'
    path: string
    runtimeId: string
    projectId?: string
    computer?: { ownerId: string; deviceId: string }
    workspaceId?: string
    scratchId?: string
    state?: 'preparing' | 'ready' | 'failed' | 'cancelled'
  } // Its project folder
  projectFork?: {
    sourceSessionId: string
    kind: 'fork' | 'side-chat'
    context: 'portable'
    state: 'copying' | 'ready'
    omittedHistory?: boolean
  }
  projectOrganization?: {
    pinned?: boolean
    order?: number
    revision?: number
    settledAt?: string | null
    snoozedAt?: string | null
    snoozedUntil?: string | null
    settlementStatus?: 'pending' | 'ready' | 'failed'
  }
  /** This viewer gets its push notifications. Absent from a backend that predates watching. */
  watching?: boolean
  /** This conversation is backed by a long-lived Claude Code runtime session. */
  claudeCodeRuntimeAttached?: boolean
  agentRuntime?: AgentProvider
  runtimeId?: string
  providerConnectionId?: string
  runtimeLabel?: string
  /** A reply running right now, on any client. */
  activeRun?: { streamId: string; startedAt: string | null } | null
  /** Owner-only: assistant turn boundaries so far, and how many were read on any device. */
  activitySeq?: number
  readSeq?: number
  /** Every open question, oldest first; Desktop resolves each by id after a reply or dismissal. */
  inputRequests?: AgentInputRequest[]
  botOnboarding?: 'pending' | 'active' | 'completed' | 'started'
  /** Someone asked who can sign this conversation's agent in; their message waits for it. */
  signInRequest?: AgentSignInRequest
  /** The newest message, for the row's preview: raw markdown cut short, empty for files only.
   *  `from` names its sender in a group chat, unless it was the viewer. */
  lastMessage?: { text: string; from?: string }
}

export type AgentSignInRequest = {
  runtimeId: string
  requesterId: string
  requesterName: string
  askedUserIds: string[]
  askedName: string
  askedAt: string
}

export type AgentConversationActivitySource = {
  origin: 'ngertiin' | 'slack' | 'trigger' | 'mcp' | 'unknown'
  linkedSlackThread: boolean
}

/** How a trigger fired, recorded per run so a schedule, a provider webhook and
 *  a Run-now press are distinguishable in the Trigger's run list. */
export type AgentTriggerRunKind = 'scheduled' | 'webhook' | 'manual'

export type AgentConversationTriggerRun = {
  id: string
  kind?: AgentTriggerRunKind
}

export type AgentSlackThread = {
  workspaceId: string
  channelId: string
  threadTs: string
  url: string | null
}

export type {
  AgentConversationCredentialsResponse,
  AgentCredentialAccess,
  AgentCredentialOptions,
  AgentCredentialSelection,
} from './agent-credential-types.ts'

export type AgentActiveRun = {
  streamId: string
  startedAt: string | null
}

export type AgentMessageMetadata = {
  version: 1
  sender: {
    type: 'user' | 'agent' | 'system'
    id: string
    displayName: string
    avatarURL?: string
    agentRuntime?: AgentProvider
    /** An agent token's message: the user it acts for. */
    onBehalfOf?: { id: string; displayName: string }
  }
  source: 'ngertiin' | 'slack' | 'discord' | 'lark' | 'agent.thread' | 'agent.resource'
  sentAt: string
  /** The session an agent.thread message came from. */
  decision?: import('../components/agent/panel/decisionNotice').DecisionNotice
  sourceSessionId?: string
  /** The message this one replies to. */
  replyTo?: AgentMessageReply
  /** A person's answer to question card `requestId`, posted for them; `answeredIn` if in the Inbox. */
  requestId?: string
  answeredIn?: 'inbox'
  /** A Discord author with no verified Ngertiin identity; the name is theirs to choose. */
  unattested?: true
  /** Teammates it @mentions, as the server resolved them. */
  mentions?: AgentMessageMention[]
  references?: (
    | { kind: 'bot'; id: string; addressed?: true }
    | { kind: 'flow' | 'code' | 'project'; id: string }
  )[]
  /** A channel's wake notice: the newest post it brought. */
  channelPost?: AgentChannelPost
}

export type AgentPersistedMessage = {
  metadata?: AgentMessageMetadata
  id: string
  role: 'user' | 'assistant'
  parts: unknown[]
  turnOrigin?: 'autonomous'
  excludedFromContext?: boolean
  turnKind?: 'plan-approval'
  stoppedByUser?: boolean
  /** ISO time the message was first persisted — turn start for user
   *  messages, turn end for assistant messages. */
  createdAt?: string
  /** Viewer's stored reaction to this assistant message. */
  feedback?: 'up' | 'down'
}

export type {
  AgentTimelineDelegate,
  AgentTimelineEvent,
  AgentTimelinePerson,
  AgentTimelineRuntime,
} from './agent-timeline-types'

export type AgentConversationDetail = AgentConversation & {
  pendingPostIds?: string[]
  pendingPosts?: AgentPersistedMessage[]
  messages: AgentPersistedMessage[]
  /** Absolute transcript index of messages[0]; > 0 when fetched with `tail` and earlier
   *  messages exist (page backwards with agentGetConversationMessages). */
  messagesFirstIndex?: number
  messageWindow?: { baseIndex: number; hashes: string[]; reused: number }
  runtimeState?: import('../lib/runtimeExecution').RuntimeExecution
  transcriptUpdatedAt?: string | null
  activeRun?: AgentActiveRun | null
  slackThread?: AgentSlackThread | null
  timelineEvents?: import('./agent-timeline-types').AgentTimelineEvent[]
  /** The runtime's guess at the next prompt, offered in the composer. */
  promptSuggestion?: string | null
}

export type AgentConversationFileSource = {
  runtimeId: string
  runtimeLabel?: string
  title: string
  historical: boolean
}

export type AgentConversationMessagesPage = {
  messages: AgentPersistedMessage[]
  firstIndex: number
}

export type AgentConversationsPage = {
  conversations: AgentConversation[]
  nextCursor: string | null
  hasMore: boolean
}

export type {
  AgentConversationPerson,
  GeneralAccess,
  ConversationAccess,
  BotPresence,
  AgentFace,
  AgentConversationParticipant,
  ConversationAccessState,
  ChannelAgent,
  ChannelFace,
} from './conversation-people.ts'
export type {
  WorkspaceSelection,
  ProjectMoveRequest,
  ProjectMoveDestination,
  ConversationMoveCheck,
} from './project-moves.ts'
export type { AgentTokenUsageSummary, AgentTokenUsageProviderTotal } from './conversation-usage.ts'
