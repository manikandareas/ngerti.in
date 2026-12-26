import { ObjectId } from 'mongodb'

import { grantPersonal, openAccount } from '@/lib/billing/grants'
import { cloudStore } from '@/lib/billing/records'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { reverseDebit } from '@/lib/metering/corrections'
import { CREDIT, MAX_CREDITS, MAX_SECONDS, MAX_RUN_AI } from '@/lib/metering/journal'
import { stopWork } from '@/lib/metering/stop'
import { trialSource } from '@/lib/waitlist-store'

import { audit } from './audit'
import { trialGrant } from './founder-trial'
import { emptyPolicy } from './policy'

import type { Command } from './contract'
import type { Policy } from './store'
import type { Change } from '@/lib/billing/mutation'
import type { Account } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'
import type { NgertiinTeamDoc } from '@/lib/identity/shared'
import type { WaitlistEntry } from '@/lib/waitlist-store'

export const caps = {
  credits: MAX_CREDITS,
  seconds: MAX_SECONDS,
  // One bounded run or one Computer reservation. Larger cases stay open.
  reverse: { ai_nano_usd: MAX_RUN_AI, computer_seconds: 3600 },
}
export const review = () =>
  new AppError(403, 'review_required', 'This change needs independent review and is disabled')
export const self = () =>
  new AppError(403, 'self_adjustment', 'You cannot adjust your own allowance')
export const limitsOf = (p: Policy) => ({
  credits: (p.limits?.ai_nano_usd ?? caps.credits * CREDIT) / CREDIT,
  seconds: p.limits?.computer_seconds ?? caps.seconds,
})
export async function teamFor(tx: Transaction, teamId: string, lock = false) {
  const where = { _id: new ObjectId(teamId), deletedAt: { $exists: false as const } }
  const opts = {
    session: tx.session,
    projection: { members: 1, ownerID: 1, billing: 1, boxVcpuLimit: 1, createdAt: 1 },
  }
  const team = lock
    ? await teams().findOneAndUpdate(where, { $set: { cloudFence: crypto.randomUUID() } }, opts)
    : await teams().findOne(where, opts)

  if (!team) throw unavailable()

  return team
}

export function isOwn(team: NgertiinTeamDoc, owner: string) {
  return (
    team.ownerID.equals(owner) || team.members.some((m) => !m.deletedAt && m.userId.equals(owner))
  )
}

async function checkCustomer(tx: Transaction, owner: string, teamId: string, userId?: string) {
  const org = await teamFor(tx, teamId, true)

  if (isOwn(org, owner) || userId === owner) throw self()
  if (userId) {
    const people = await users()
      .find(
        { _id: { $in: [new ObjectId(owner), new ObjectId(userId)] } },
        { session: tx.session, projection: { email: 1 } },
      )
      .toArray()

    if (people.length !== 2) throw unavailable()
    if (new Set(people.map((p) => p.email.trim().toLowerCase())).size !== 2) throw self()
  }
}

type Fund = Extract<Command, { action: 'activate_trial' | 'grant' | 'limits' | 'reverse' }>
async function correctDebit(
  tx: Transaction,
  owner: string,
  c: Extract<Fund, { action: 'reverse' }>,
  change: Change,
  account: Account | null,
) {
  const { buckets, journal, periods } = cloudStore()
  const opts = { session: tx.session }
  const { teamId } = c

  const debit = await journal.findOne({ teamId, _id: c.debitId, kind: 'debit' }, opts)

  if (!debit) throw unavailable()
  await checkCustomer(tx, owner, teamId, debit.userId)
  if (debit.amount > caps.reverse[debit.unit] || c.amount > debit.amount) throw review()
  const bucket = await buckets.findOne(
    { teamId, _id: debit.bucketId, revision: c.bucketRevision },
    opts,
  )
  const period = await periods.findOne({ teamId, _id: debit.periodId }, opts)

  if (
    !bucket ||
    !period ||
    period.frozen ||
    period.end <= tx.now ||
    account?.authority !== 'cloud' ||
    account.seat?.userId !== debit.userId
  )
    throw stale()
  if (await journal.findOne({ teamId, kind: 'reverse', sourceId: debit._id }, opts))
    throw new AppError(409, 'already_corrected', 'This debit was already corrected')
  await reverseDebit(change, debit._id, c.amount)

  return {
    subject: debit._id,
    before: `${String(debit.amount)} ${debit.unit}`,
    after: `${String(debit.amount - c.amount)} ${debit.unit}`,
  }
}

async function changeLimits(
  tx: Transaction,
  p: Policy,
  c: Extract<Fund, { action: 'limits' }>,
  account: Account | null,
  after: string,
) {
  if (account?.authority !== 'cloud') throw unavailable()
  const old = limitsOf(p)

  if (old.credits === c.credits && old.seconds === c.seconds) throw stale()
  p.limits = { ai_nano_usd: c.credits * CREDIT, computer_seconds: c.seconds }
  if (account.seat && (old.credits > c.credits || old.seconds > c.seconds))
    await stopWork(tx, account.seat)

  return { before: `${String(old.credits)} credits, ${String(old.seconds)} s`, after }
}

export async function activateApprovedTrial(
  tx: Transaction,
  invite: NonNullable<WaitlistEntry['invitation']>,
) {
  const { teamId, trialApproval, id: invitationId } = invite

  if (!trialApproval || !teamId || invite.revokedAt || invite.expiresAt <= tx.now) return
  const changes = await funding(
    tx,
    trialApproval.ownerId,
    emptyPolicy(teamId),
    { action: 'activate_trial', teamId, invitationId },
    { transaction: tx, teamId, actorId: 'system', key: trialSource(invitationId), reason: 'trial' },
  )

  await audit(tx, {
    actor: 'system',
    action: 'activate_trial',
    teamId,
    caseRef: trialApproval.caseRef,
    reason: 'trial',
    ...changes,
  })
}

export async function funding(
  tx: Transaction,
  owner: string,
  p: Policy,
  command: Fund,
  change: Change,
) {
  const c = command.action === 'activate_trial' ? await trialGrant(tx, command) : command
  const { accounts } = cloudStore()
  const opts = { session: tx.session }
  const teamId = c.teamId
  const account = await accounts.findOne({ _id: teamId }, opts)

  if (c.action === 'reverse') return correctDebit(tx, owner, c, change, account)
  await checkCustomer(tx, owner, teamId, c.action === 'grant' ? c.userId : account?.seat?.userId)
  if (c.credits > caps.credits || c.seconds > caps.seconds) throw review()
  const after = `${String(c.credits)} credits, ${String(c.seconds)} s`

  if (c.action === 'limits') return changeLimits(tx, p, c, account, after)
  if (
    (account?.revision ?? 0) !== c.accountRevision ||
    (account && account.contactId !== c.contactId)
  )
    throw stale()
  if (!account) await openAccount(change, c.contactId)
  await grantPersonal(change, {
    beneficiary: c.userId,
    revision: account?.revision ?? 1,
    sourceId:
      command.action === 'activate_trial'
        ? trialSource(command.invitationId)
        : `operator-${change.key}`,
    start: tx.now,
    end: new Date(tx.now.getTime() + c.days * 86400_000),
    credits: c.credits,
    seconds: c.seconds,
  })

  return { subject: c.userId, before: 'unfunded', after: `${after} / ${String(c.days)} days` }
}
