import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { blocked, disabled, enforce, GLOBAL, policy } from '@/lib/cloud-admin/policy'
import { AppError } from '@/lib/errors'
import { AI_CONSENT_VERSION } from '@/lib/identity/ai-consent'
import { teams, users } from '@/lib/identity/shared'
import { inTokenTeamScope } from '@/lib/identity/token-team-scope'
import { managedCatalog, noticeId } from '@/lib/managed-ai/catalog'

import type { Account, Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'
import type { NgertiinUserDoc } from '@/lib/identity/shared'

export const unavailable = () => new AppError(404, 'not_found', 'Cloud resource unavailable')
export const stale = () =>
  new AppError(409, 'runtime_changed', 'Refresh the current Cloud assignment')
export const suspended = () =>
  new AppError(403, 'workspace_suspended', 'New Cloud work is suspended')

export function sameSeat(a: Seat | undefined, b: Seat) {
  return (
    a?.teamId === b.teamId && a.userId === b.userId && a.joinedAt.getTime() === b.joinedAt.getTime()
  )
}

async function consentForSeat(
  session: Transaction['session'],
  seat: Seat,
  aiConsent: NgertiinUserDoc['aiConsent'],
) {
  const offer = managedCatalog(seat)
  const notice = offer
    ? await cloudStore().notices.findOne({ _id: noticeId(seat), ...seat }, { session })
    : null
  const consent = offer
    ? notice?.version === offer.version && notice.accepted
    : config.cloud.fixtures && aiConsent?.version === AI_CONSENT_VERSION && aiConsent.accepted

  return { consent, noticeRevision: notice?.revision ?? 0 }
}

// Serialize spend with removal, deletion and consent changes. Read-only projections
// use the same snapshot without writing either identity document.
export async function currentMember(
  { session }: Transaction,
  { teamId, userId }: Member,
  lock = false,
) {
  if (!inTokenTeamScope(teamId) || !/^[a-f0-9]{24}$/.test(teamId) || !/^[a-f0-9]{24}$/.test(userId))
    throw unavailable()
  const live = { deletedAt: { $exists: false } } as const
  const user = { _id: new ObjectId(userId), ...live }
  const team = {
    _id: new ObjectId(teamId),
    ...live,
    members: { $elemMatch: { userId: user._id, ...live } },
  }
  const fence = { $set: { cloudFence: randomUUID() } }
  const options = {
    session,
    returnDocument: 'after' as const,
    projection: { members: 1, name: 1, billing: 1, boxVcpuLimit: 1 },
  }
  const org = lock
    ? await teams().findOneAndUpdate(team, fence, options)
    : await teams().findOne(team, options)
  const member = org?.members.find((m) => m.userId.equals(user._id) && !m.deletedAt)

  if (!org || !member) throw unavailable()
  const userOptions = { session, projection: { aiConsent: 1 } }
  const person = lock
    ? await users().findOneAndUpdate(user, fence, userOptions)
    : await users().findOne(user, userOptions)

  if (!person) throw unavailable()

  const seat = { teamId, userId, joinedAt: member.joinedAt }

  return {
    seat,
    teamName: org.name,
    role: member.role,
    legacy:
      org.boxVcpuLimit !== undefined || Boolean(org.billing && Object.keys(org.billing).length),
    ...(await consentForSeat(session, seat, person.aiConsent)),
  }
}

export function assertCloudAuthority() {
  const { enabled, fixtures, managedAI, aiProvider, budget } = config.cloud

  if (!enabled || !(fixtures || (managedAI && aiProvider?.location && budget))) throw unavailable()
  if (config.cloud.stopped) throw suspended()
}

export function isContact(account: Account, seat: Seat, role: string) {
  return (
    role === 'ADMINISTRATOR' &&
    account.contactId === seat.userId &&
    account.contactJoinedAt instanceof Date &&
    account.contactJoinedAt.getTime() === seat.joinedAt.getTime()
  )
}

export async function assignable(tx: Transaction, account: Account) {
  if (
    config.cloud.loginInvite ||
    !config.cloud.enrollment ||
    config.cloud.stopped ||
    account.authority !== 'cloud' ||
    account.seat ||
    account.suspended
  )
    return false

  const master = await policy(tx, GLOBAL)
  const team = await policy(tx, account._id)

  if (disabled(master, 'enrollment', tx.now) || blocked(team, account.contactId, tx.now))
    return false

  return currentContact(tx, account)
}

export async function currentContact(tx: Transaction, account: Account) {
  try {
    const { seat, role, legacy } = await currentMember(tx, {
      teamId: account._id,
      userId: account.contactId,
    })

    return !legacy && isContact(account, seat, role)
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') return false
    throw error
  }
}

export async function activePeriod({ session, now }: Transaction, seat: Seat) {
  return cloudStore().periods.findOne(
    {
      teamId: seat.teamId,
      userId: seat.userId,
      joinedAt: seat.joinedAt,
      start: { $lte: now },
      end: { $gt: now },
    },
    { session },
  )
}

function requireManagedConsent(consent: boolean) {
  if (!config.cloud.managedAI)
    throw new AppError(503, 'managed_ai_unavailable', 'Managed AI is disabled')
  if (!consent) throw new AppError(403, 'ai_consent_required', 'Review the current AI notice')
}

export async function authorize(
  tx: Transaction,
  member: Member,
  revision: number,
  model: 'customer' | 'cloud' | 'none',
) {
  assertCloudAuthority()
  if (!config.cloud.fixtures && model === 'customer') throw unavailable()
  await enforce(tx, member, model === 'cloud' ? 'ai' : 'all')
  const { seat, consent, legacy, noticeRevision } = await currentMember(tx, member, true)
  // This write serializes admission with a concurrent suspension or refund.
  const account = await cloudStore().accounts.findOneAndUpdate(
    { _id: seat.teamId },
    { $set: { admissionFence: randomUUID() } },
    { session: tx.session },
  )

  if (legacy || account?.authority !== 'cloud' || !sameSeat(account.seat, seat)) throw unavailable()
  if (account.revision !== revision) throw stale()
  if (account.suspended) throw suspended()
  const period = await activePeriod(tx, seat)

  if (!period || period.frozen || period.source !== (config.cloud.fixtures ? 'manual' : 'pilot'))
    throw new AppError(403, 'billing_action_required', 'No active Cloud grant')
  if (model === 'cloud') requireManagedConsent(consent)

  return { account, period, seat, noticeRevision }
}
