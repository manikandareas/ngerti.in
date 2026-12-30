import { db } from '@/lib/db'

import type { Period, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

// The address is the id. A public signup and a provider receipt prove no ownership.
export type WaitlistEntry = {
  _id: string
  useCase?: string
  createdAt: Date
  providerAcceptedAt?: Date
  providerMessageId?: string
  firstInviteSentAt?: Date
  invitation?: {
    id: string
    approvedAt?: Date
    trialApproval?: { ownerId: string; caseRef: string }
    expiresAt: Date
    delivery:
      'queued' | 'sending' | 'provider_accepted' | 'invalid_address' | 'unknown' | 'simulated'
    providerMessageId?: string
    revokedAt?: Date
    activatedAt?: Date
    userId?: string
    teamId?: string
    joinedAt?: Date
  }
}

export const waitlist = () => db().collection<WaitlistEntry>('waitlist')

// Only a digest of the random browser ID and two dates. No link to a waitlist entry.
export const visitors = () =>
  db().collection<{ _id: string; lastSeenAt: Date; lastSignupAt?: Date }>('waitlist_visitors')

export const founderTrial = { credits: 150, seconds: 60 * 3600, days: 30 }

export const trialPrefix = 'founder-'

export const trialSource = (invitationId: string) => trialPrefix + invitationId

export async function trialStatus(
  tx: Transaction,
  seat: Seat,
  period: Period | null,
  canStart: boolean,
) {
  if (period?.sourceId.startsWith(trialPrefix)) return 'granted' as const
  if (!canStart) return
  const entry = await waitlist().findOne(
    {
      'invitation.teamId': seat.teamId,
      'invitation.userId': seat.userId,
      'invitation.joinedAt': seat.joinedAt,
    },
    { session: tx.session, projection: { _id: 1 } },
  )

  if (entry) return 'pending' as const
}

export const openInvitation = (email: string, now: Date) => ({
  _id: email,
  'invitation.expiresAt': { $gt: now },
  'invitation.revokedAt': { $exists: false },
  'invitation.activatedAt': { $exists: false },
})
