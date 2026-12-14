import type { AgentProvider } from '../types/runtime.ts'

/** Someone on a conversation: its owner, or a teammate who joined it. */
export type AgentConversationPerson = {
  id: string
  name: string
  email: string
  avatarURL?: string
  /** Former team member (removed, or account deleted) — render dimmed with a "Deactivated" tag. */
  deactivated?: boolean
}

/** Owner first, then whoever spoke here or was invited from Share. */
/** Who in the team may open a session without an invite; only a chat offers 'reply'. */
export type GeneralAccess = 'none' | 'view' | 'reply'

/** A participant replies while they may use the computer the session runs on; else they read. */
export type ConversationAccess = 'owner' | 'reply' | 'view'

/** Whether an agent can reply now, as the server works it out (#3308). */
export type BotPresence =
  | { state: 'online' }
  | { state: 'busy' }
  | {
      state: 'offline'
      reason:
        | 'owner_removed'
        | 'runtime_deleted'
        | 'runtime_disabled'
        | 'computer_offline'
        | 'sign_in_required'
        | 'usage_limit'
      resetsAt?: string
    }

/** What makes a person an agent: the face it shows, whether this viewer may take it out, and
 *  whether it can reply now. */
export type AgentFace = {
  isChiefOfStaff?: boolean
  avatar?: string
  /** The tint a Bot's face sits on, e.g. `sky`. Absent: none. */
  avatarBackground?: string
  provider?: AgentProvider
  removable?: boolean
  presence?: BotPresence
}

export type AgentConversationParticipant = AgentConversationPerson & {
  isOwner: boolean
  role: ConversationAccess | null
  /** Set on a channel's agent, which the Share card lists among its people. */
  agent?: AgentFace
}

export type ConversationAccessState = {
  generalAccess: GeneralAccess
  participants: AgentConversationParticipant[]
}

/** An agent in a channel: its session, which is the agent. */
export type ChannelAgent = AgentFace & { sessionId: string; title: string; ownerId: string }

/** A member a chat's icon shows (up to two, whoever spoke last first): a person, or an agent by its session. */
export type ChannelFace = {
  id: string
  name: string
  avatarURL?: string
  agent?: {
    avatar?: string
    avatarBackground?: string
    provider?: AgentProvider
    isChiefOfStaff?: boolean
  }
}
