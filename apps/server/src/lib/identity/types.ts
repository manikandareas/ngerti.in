import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

export type BindingShareDefault = 'private' | 'team'

export type NgertiinUser = {
  id: string
  email: string
  name: string
  username: string
  avatarURL: string
  language: string
  createdAt: string
}

export type NgertiinTeamRole = 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER'

export type NgertiinTeam = {
  id: string
  name: string
  avatarUrl: string
  ownerID: string | null
  contactEmails: string[]
  allowedEmailDomains: string[]
  allowPersonalComputers?: boolean
  agentRuntime: OpenAbProvider
  /** Who a newly connected binding is shared with when its owner does not say. */
  bindingShareDefault?: BindingShareDefault
  createdAt: string
  role?: NgertiinTeamRole
  billing: TeamBillingSummary
}

export type TeamUpdateInput = {
  name?: string
}

export type TeamMembership = {
  role: NgertiinTeamRole
  team: NgertiinTeam
}

export type NgertiinTeamMember = NgertiinUser & {
  role: NgertiinTeamRole
  joinedAt: string
  // Set only for members surfaced via `includeRemoved` — the ISO time the
  // member was removed (soft-deleted) from the team. Absent for active members.
  removedAt?: string
}

export type AuthenticatedIdentity = {
  user: NgertiinUser
  cacheHit: boolean
  provider: 'ngertiin'
  /** Set when the token is a sign-in session rather than an agent-run JWT. */
  sessionId?: string
  /** A JWT minted for an agent run, not a sign-in. */
  agentRun?: boolean
}

/** Compatibility summary for older clients. Access is always free. */
export type TeamBillingSummary = { activated: boolean; active: boolean }
export type TeamBilling = Record<string, unknown>
