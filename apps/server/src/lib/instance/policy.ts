// Self-hosted `single_org` policy: one org per instance, created by the first
// verified user; afterwards sign-up needs an invitation or an allowed email
// domain. Cloud additionally requires an active invitation. Core agent/turn/provider code
// must never import this module.
import { MongoServerError, ObjectId } from 'mongodb'

import { config } from '@/config'
import { signupEnabled } from '@/lib/cloud-admin/policy'
import { db } from '@/lib/db'
import { extractEmailDomain } from '@/lib/email-domains'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { teamInvitations } from '@/models/team'

import type { NgertiinTeamDoc } from '@/lib/identity/shared'

const LIVE = { deletedAt: { $exists: false } } as const

export const isSingleOrg = (): boolean => config.instance.mode === 'single_org'

/** The org this instance serves: the configured one, else the oldest live org. */
export async function primaryTeam(): Promise<NgertiinTeamDoc | null> {
  const id = config.instance.primaryTeamId

  if (id) return ObjectId.isValid(id) ? teams().findOne({ _id: new ObjectId(id), ...LIVE }) : null

  return teams().findOne(LIVE, { sort: { createdAt: 1, _id: 1 } })
}

export async function canCreateTeam(): Promise<boolean> {
  if (!isSingleOrg()) return true

  return !(await teams().findOne(LIVE, { projection: { _id: 1 } }))
}

const setupLock = () => db().collection<{ _id: string; at: Date }>('instance_setup')

/**
 * Claims first-run setup. Throws once any org exists or another request won the
 * claim. shortcut: the lock is permanent, so deleting the only org needs the
 * operator to drop `instance_setup`; revisit if org deletion becomes self-serve.
 */
export async function claimTeamCreation(): Promise<void> {
  if (!isSingleOrg()) return
  const refuse = () =>
    new AppError(403, 'team_creation_disabled', 'This server hosts a single organization')

  if (!(await canCreateTeam())) throw refuse()
  try {
    await setupLock().insertOne({ _id: 'single_org', at: new Date() })
  } catch (err) {
    throw err instanceof MongoServerError && err.code === 11000 ? refuse() : err
  }
}

/** Refuses a new account unless setup is open, it was invited, or its domain is allowed. */
export async function assertSignupAllowed(email: string): Promise<void> {
  if (config.cloud?.enabled) {
    if (config.cloud.enrollment && !config.cloud.stopped && (await signupEnabled())) {
      const { loginInvite, budget } = config.cloud
      const now = Date.now()

      if (loginInvite) {
        if (budget && Date.parse(budget.start) <= now && now < Date.parse(budget.end) && loginInvite(email)) return
        throw new AppError(403, 'signup_not_allowed', 'Cloud enrollment requires an invitation')
      }
      const invitations = teamInvitations().find({
        inviteeEmail: email.trim().toLowerCase(),
        acceptedAt: { $exists: false },
        rejectedAt: { $exists: false },
      }, { projection: { teamId: 1 } })

      for await (const invitation of invitations) {
        if (await teams().findOne({ _id: invitation.teamId, ...LIVE }, { projection: { _id: 1 } })) return
      }
    }
    throw new AppError(403, 'signup_not_allowed', 'Cloud enrollment requires an invitation')
  }
  if (!isSingleOrg() || (await canCreateTeam())) return
  // Same normalization as normalizeInviteeEmail (lib/team-invitations pulls in an import cycle).
  const normalized = email.trim().toLowerCase()
  const team = await primaryTeam()
  // Only the primary org's invitations count: other orgs stay readable after a switch to single_org.
  const invited =
    team &&
    (await teamInvitations().findOne({
      teamId: team._id,
      inviteeEmail: normalized,
      acceptedAt: { $exists: false },
      rejectedAt: { $exists: false },
    }))

  if (invited) return
  const domain = extractEmailDomain(normalized)

  if (domain && team?.allowedEmailDomains?.includes(domain)) return
  throw new AppError(
    403,
    'signup_not_allowed',
    'Ask an administrator of this organization to invite you',
  )
}

/** Admins may always connect; members only while the org allows personal computers. */
export async function assertPersonalComputersAllowed(userId: string): Promise<void> {
  if (!isSingleOrg()) return
  const team = await primaryTeam()

  if (team?.allowPersonalComputers !== false) return
  const admin = team.members.some(
    (m) => !m.deletedAt && m.userId.toHexString() === userId && m.role === 'ADMINISTRATOR',
  )

  if (!admin)
    throw new AppError(
      403,
      'personal_computers_disabled',
      'Your organization does not allow connecting personal computers',
    )
}
