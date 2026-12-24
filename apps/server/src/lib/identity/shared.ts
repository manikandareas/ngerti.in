import { config } from '@/config'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { db } from '@/lib/db'

import type { UserMfa, UserMfaPending } from '@/lib/identity/mfa'
import type { SignupSource } from '@/lib/identity/signup-source'
import type {
  NgertiinTeam,
  NgertiinTeamRole,
  NgertiinUser,
  TeamBilling,
  TeamBillingSummary,
} from '@/lib/identity/types'
import type { Collection, ObjectId } from 'mongodb'

export type NgertiinUserDoc = {
  cloudFence?: string
  _id: ObjectId
  email: string
  name: string
  username: string
  avatarURL: string
  language: string
  automaticCodeTitles?: boolean
  aiConsent?: { version: string; accepted: boolean; updatedAt: Date }
  passwordHash?: string
  sessionsInvalidBefore?: number
  profileEdited?: boolean
  appleID?: string
  googleID?: string
  oidcID?: string
  /** Where the account came from, set once at signup (signup-source.ts). */
  signupSource?: SignupSource
  /** Optional two-factor authentication (mfa.ts). */
  mfa?: UserMfa
  mfaPending?: UserMfaPending
  mfaFailures?: { count: number; since: Date }
  /** A passkey ceremony's challenge for this account (mfa-passkeys.ts). */
  passkeyChallenge?: { value: string; createdAt: Date }
  createdAt: Date
  updatedAt: Date
  deletedAt?: Date
}

export type NgertiinTeamDoc = {
  cloudFence?: string
  /** Approval claims serialize with team/member revocation on this document. */
  discordApprovalFence?: string
  _id: ObjectId
  name: string
  avatarUrl: string
  ownerID: ObjectId
  contactEmails: string[]
  allowedEmailDomains?: string[]
  /** `single_org` policy; unset allows members to connect personal computers. */
  allowPersonalComputers?: boolean
  /** Stored value; the retired `ngertiin` and absent both map to Claude Code. */
  agentRuntime?: string
  /** Unset is `private`. */
  bindingShareDefault?: string
  members: {
    userId: ObjectId
    role: NgertiinTeamRole
    joinedAt: Date
    deletedAt?: Date
  }[]
  billing?: TeamBilling
  /** vCPUs the team's running Boxes may use; written only by the billing service. */
  boxVcpuLimit?: number
  /** Held while a Box starts in this team, so two starts cannot both pass its limit. */
  boxStartLease?: { token: string; until: Date }
  createdAt: Date
  updatedAt: Date
  deletedAt?: Date
}

export const users = (): Collection<NgertiinUserDoc> => db().collection<NgertiinUserDoc>('users')

export const teams = (): Collection<NgertiinTeamDoc> => db().collection<NgertiinTeamDoc>('teams')

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function mapUser(user: NgertiinUserDoc): NgertiinUser {
  return {
    id: user._id.toHexString(),
    email: user.email,
    name: user.name,
    username: user.username,
    avatarURL: user.avatarURL,
    language: user.language,
    createdAt: user.createdAt.toISOString(),
  }
}

export function mapTeam(team: NgertiinTeamDoc): NgertiinTeam {
  return {
    id: team._id.toHexString(),
    name: team.name,
    avatarUrl: team.avatarUrl,
    ownerID: team.ownerID.toHexString(),
    contactEmails: team.contactEmails,
    allowedEmailDomains: team.allowedEmailDomains ?? [],
    // A single-org policy; absent elsewhere so clients only offer it there.
    ...(config.instance.mode === 'single_org'
      ? { allowPersonalComputers: team.allowPersonalComputers !== false }
      : {}),
    agentRuntime: runtimeProvider(team.agentRuntime),
    bindingShareDefault: team.bindingShareDefault === 'team' ? 'team' : 'private',
    createdAt: team.createdAt.toISOString(),
    billing: summarizeBilling(),
  }
}

/** Compatibility for older clients: every workspace has full access. */
export function summarizeBilling(): TeamBillingSummary {
  return { activated: true, active: true }
}
