import { config } from '@/config'
import { InvalidRecipientError, isEmailConfigured, sendEmail } from '@/lib/email'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { invitedLetter, renderLetter } from '@/lib/waitlist-email'
import { founderTrial, openInvitation, waitlist } from '@/lib/waitlist-store'

import { invitationDeadline, requireTrialBudget, trialRows } from './founder-trial'
import { waitlistFunnel } from './funnel'
import { applications } from './lists'
import { disabled } from './policy'

import type { Command, Query, WaitlistRow } from './contract'
import type { Policy } from './store'
import type { Transaction } from '@/lib/billing/storage'
import type { WaitlistEntry } from '@/lib/waitlist-store'

type Decision = Extract<Command, { email: string }>

function reserved(invite: WaitlistEntry['invitation'], now: Date) {
  return (
    invite?.trialApproval !== undefined &&
    !invite.revokedAt &&
    !invite.teamId &&
    invite.expiresAt > now
  )
}

function canInvite(global: Policy, now: Date) {
  const { enrollment, stopped, loginInvite, fixtures } = config.cloud

  return (
    enrollment &&
    !stopped &&
    !loginInvite &&
    !disabled(global, 'enrollment', now) &&
    !disabled(global, 'ai', now) &&
    !disabled(global, 'provisioning', now) &&
    (fixtures ||
      (config.cloud.managedAI &&
        Boolean(config.cloud.aiProvider?.location) &&
        config.cloud.provisioning &&
        isEmailConfigured()))
  )
}

export async function readWaitlist(
  tx: Transaction,
  global: Policy,
  days: number,
  query: NonNullable<Query['waitlist']>,
) {
  const { now } = tx
  const { rows: page, ...pagination } = await applications(tx, query)
  const access = await trialRows(tx, global, page)
  const deadline = await invitationDeadline(tx)
  const resendUntil =
    !deadline &&
    canInvite(global, now) &&
    page.some(({ invitation }) => reserved(invitation, now) && !invitation?.activatedAt)
      ? (await invitationDeadline(tx, true))?.toISOString()
      : undefined
  const rows = page.map(
    ({
      _id: email,
      createdAt,
      useCase,
      invitation: invite,
      accounts,
      firstInviteSentAt,
    }): WaitlistRow => {
      const common = {
        email,
        joined: createdAt.toISOString(),
        useCase,
        invited: (invite?.approvedAt ?? firstInviteSentAt)?.toISOString(),
        revoked: invite?.revokedAt?.toISOString(),
      }
      const user = accounts[0]

      if (invite?.activatedAt) {
        const verified = {
          ...common,
          verified: invite.activatedAt.toISOString(),
          invitationId: invite.id,
        }

        if (!user || user.deletedAt || !user._id.equals(invite.userId))
          return { ...verified, status: 'review' }
        if (!invite.teamId) return { ...verified, userId: invite.userId, status: 'verified' }

        return { ...verified, userId: invite.userId, ...access(invite) }
      }
      if (user)
        return {
          ...common,
          status: 'existing_account',
          userId: user.deletedAt ? undefined : user._id.toHexString(),
        }
      if (!invite) return { ...common, status: 'waiting' }

      if (invite.revokedAt) return { ...common, status: 'revoked' }

      return {
        ...common,
        status: invite.expiresAt <= now ? 'expired' : 'invited',
        expires: invite.expiresAt.toISOString(),
        invitationId: invite.id,
        delivery: invite.delivery,
        resendUntil: reserved(invite, now) ? resendUntil : undefined,
      }
    },
  )

  return {
    rows,
    ...pagination,
    funnel: await waitlistFunnel(tx, days),
    next:
      !query.order && pagination.counts.all > pagination.pageSize ? rows.at(-1)?.email : undefined,
    canInvite: Boolean(deadline) && canInvite(global, now),
    inviteUntil: deadline?.toISOString(),
    trial: founderTrial,
  }
}

export async function decideInvitation(
  tx: Transaction,
  global: Policy,
  c: Decision,
  id: string,
  trialApproval: { ownerId: string; caseRef: string },
) {
  const { session, now } = tx
  const entry = await waitlist().findOne({ _id: c.email }, { session })

  if (!entry) throw unavailable()
  const previous = entry.invitation

  if (
    previous?.activatedAt ||
    (await users().findOne({ email: c.email }, { session, projection: { _id: 1 } }))
  )
    throw stale()
  if (c.action === 'invite') {
    if (previous && !previous.revokedAt) throw stale()
  } else {
    if (previous?.id !== c.invitationId || previous.revokedAt) throw stale()
    if (c.action === 'revoke_invite') {
      if (previous.expiresAt <= now) throw stale()
      await waitlist().updateOne(
        { _id: c.email },
        { $set: { 'invitation.revokedAt': now } },
        { session },
      )

      return { subject: previous.id, before: 'invited', after: 'revoked' }
    }
  }
  if (!canInvite(global, now))
    throw new AppError(409, 'service_disabled', 'Invitations are unavailable')
  const expiresAt = await requireTrialBudget(tx, reserved(previous, now))

  await waitlist().updateOne(
    { _id: c.email },
    { $set: { invitation: { id, approvedAt: now, expiresAt, delivery: 'queued', trialApproval } } },
    { session },
  )

  return { subject: id, before: previous?.id ?? 'waiting', after: 'invited' }
}

// Claim only after commit. A replay cannot send twice or overwrite a replacement.
// A timeout is ambiguous, so leave it for the owner to reconcile before resending.
export async function dispatchInvitation(email: string, id: string) {
  const entry = await waitlist().findOneAndUpdate(
    { ...openInvitation(email, new Date()), 'invitation.id': id, 'invitation.delivery': 'queued' },
    { $set: { 'invitation.delivery': 'sending' } },
  )

  if (!entry?.invitation) return
  const workspace = config.auth.workspaceOrigin ?? config.auth.publicBaseUrl
  const letter = renderLetter(invitedLetter(workspace, entry.invitation.expiresAt), {
    email,
    assets: workspace,
  })
  let delivery: typeof entry.invitation.delivery = 'simulated'
  let messageId: string | undefined

  if (!config.cloud.fixtures) {
    try {
      messageId = await sendEmail({ to: email, ...letter })
      delivery = 'provider_accepted'
    } catch (error) {
      delivery = error instanceof InvalidRecipientError ? 'invalid_address' : 'unknown'
    }
  }
  await waitlist().updateOne(
    { _id: email, 'invitation.id': id },
    {
      ...((delivery === 'provider_accepted' || delivery === 'simulated') && {
        $min: { firstInviteSentAt: new Date() },
      }),
      $set: {
        'invitation.delivery': delivery,
        ...(messageId && { 'invitation.providerMessageId': messageId }),
      },
    },
  )
}
