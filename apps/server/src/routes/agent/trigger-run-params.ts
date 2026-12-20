import type { AgentRunFrameSink } from './run-registry'
import type { ConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import type { AgentClientMeta, AgentCredentialAccess } from '@/lib/agent/db'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { LarkReplyToolContext, SlackReplyToolContext } from '@/lib/agent/tools-skilled/types'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { UIMessage } from 'ai'

export type TriggerRunParams = {
  guardedTurn?: {
    kind: 'goal' | 'board' | 'heartbeat'
    streamId: string
    /** A proactive check or Bot-started Goal turn: always private, even after reporting. */
    proactive?: boolean
    groupRoutineChannelId?: string
    beforePrompt: () => Promise<void>
  }
  // Actor for this turn. Tools and credentials always resolve as this user.
  userId: string
  // Durable conversation owner when a shared external thread is continued by
  // another teammate. Defaults to `userId`.
  conversationOwnerUserId?: string
  ngertiinToken: string
  teamId: string | undefined
  sessionId: string
  messages: UIMessage[]
  firstMessage: string
  /** Background shown to the model beside this turn's message, never stored in it. */
  turnContext?: string
  credentialAccess?: AgentCredentialAccess
  source?: string
  /** Trigger-created conversations list under their Trigger; channel bridges remain chats. */
  trigger?: ConversationTriggerRun
  // 'trigger' (Trigger-fired: no trigger tools, Full Access); interactive
  // channels omit it and default to 'user'.
  origin?: AgentSessionOrigin
  client?: AgentClientMeta
  /** The agent a new conversation runs on, already checked against the caller. */
  runtimeId?: string
  /** Optional ProviderConnection ID rechecked on admission (revocation fails immediately with provider_access_revoked). */
  providerConnectionId?: string
  /** The model and effort a new conversation starts with, already checked against its agent. */
  initialSessionConfig?: RuntimeDefaults
  /** The Bot a new conversation starts under, already checked against the caller: its credentials and mode apply. */
  parentSessionId?: string
  locale?: string
  slackReply?: SlackReplyToolContext
  larkReply?: LarkReplyToolContext
  frameSink?: AgentRunFrameSink
  /** A refused turn is not recorded as interrupted; the caller requeues its messages. */
  clientResendsRefusal?: boolean
  /** The channels whose posts this turn answers. */
  channelIds?: string[]
  /** Only channel posts started this turn: its end is not pushed to the owner. */
  channelWoken?: boolean
  /** Resolved from persisted channel posts, never from the model's input. */
  channelActors?: string[]
  privateChat?: boolean
  channelInput?: NonNullable<import('./chat-preview-run').PreviewChatTurnArgs['channelInput']>
}
