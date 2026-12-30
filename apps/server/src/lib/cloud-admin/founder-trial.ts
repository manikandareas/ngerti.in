import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { sameSeat, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { CREDIT } from '@/lib/metering/journal'
import { founderTrial, trialSource, waitlist } from '@/lib/waitlist-store'

import { projectBudget } from './budget'
import { blocked, disabled, emptyPolicy } from './policy'
import { adminStore } from './store'

import type { Command, WaitlistRow } from './contract'
import type { Policy } from './store'
import type { Transaction } from '@/lib/billing/storage'
import type { NgertiinTeamDoc } from '@/lib/identity/shared'
import type { WaitlistEntry } from '@/lib/waitlist-store'

type Invitation = NonNullable<WaitlistEntry['invitation']>
const projection = { members: 1, ownerID: 1, billing: 1, boxVcpuLimit: 1 }

export async function invitationDeadline(tx: Transaction, replacing = false) {
  const { budget, fixtures } = config.cloud
  const week = tx.now.getTime() + 7 * 86_400_000

  if (!budget) return fixtures ? new Date(week) : undefined
  const latest = Date.parse(budget.end) - founderTrial.days * 86_400_000

  if (latest <= tx.now.getTime()) return
  const projected = await projectBudget(
    tx,
    replacing
      ? undefined
      : {
          ai: founderTrial.credits * CREDIT,
          seconds: founderTrial.seconds,
        },
  )

  if (projected.status === 'active' || projected.status === 'warning')
    return new Date(Math.min(week, latest))
}

export async function requireTrialBudget(tx: Transaction, replacing = false) {
  const deadline = await invitationDeadline(tx, replacing)

  if (!deadline)
    throw new AppError(403, 'budget_exhausted', 'Review the pilot window and available budget')

  return deadline
}

function founderSeat(invite: Invitation, team?: NgertiinTeamDoc | null) {
  const { teamId, userId, joinedAt } = invite

  if (!team || !teamId || !userId || !joinedAt || !team.ownerID.equals(userId)) return
  const members = team.members.filter((m) => !m.deletedAt)
  const member = members[0]

  if (
    members.length !== 1 ||
    !member?.userId.equals(userId) ||
    member.role !== 'ADMINISTRATOR' ||
    member.joinedAt.getTime() !== joinedAt.getTime() ||
    team.boxVcpuLimit !== undefined ||
    (team.billing && Object.keys(team.billing).length)
  )
    return

  return { teamId, userId, joinedAt }
}

// Resolve the beneficiary and billing contact from the verified, original seat.
// Never accept a recipient, quantity or duration from the browser.
export async function trialGrant(
  tx: Transaction,
  c: Extract<Command, { action: 'activate_trial' }>,
) {
  const { session } = tx
  const entry = await waitlist().findOne(
    {
      'invitation.teamId': c.teamId,
      'invitation.id': c.invitationId,
      'invitation.activatedAt': { $exists: true },
      'invitation.revokedAt': { $exists: false },
    },
    { session },
  )

  if (!entry?.invitation) throw stale()
  const team = await teams().findOne(
    { _id: new ObjectId(c.teamId), deletedAt: { $exists: false } },
    { session, projection },
  )
  const seat = founderSeat(entry.invitation, team)

  if (
    !seat ||
    !(await users().findOne(
      {
        _id: new ObjectId(seat.userId),
        email: entry._id,
        deletedAt: { $exists: false },
      },
      { session, projection: { _id: 1 } },
    ))
  )
    throw stale()

  await requireTrialBudget(tx)

  return {
    action: 'grant' as const,
    teamId: seat.teamId,
    userId: seat.userId,
    contactId: seat.userId,
    accountRevision: 0,
    unlimitedAI: false,
    unlimitedComputer: false,
    ...founderTrial,
  }
}

export async function trialRows(tx: Transaction, global: Policy, page: WaitlistEntry[]) {
  const bound = page.flatMap(({ invitation }) => (invitation?.teamId ? [invitation.teamId] : []))
  const opts = { session: tx.session }
  const stoppedGlobally = config.cloud.stopped || disabled(global, 'all', tx.now)
  const { accounts, periods } = cloudStore()
  const workspaces = await teams()
    .find(
      { _id: { $in: bound.map((id) => new ObjectId(id)) }, deletedAt: { $exists: false } },
      { ...opts, projection },
    )
    .toArray()
  const policies = await adminStore()
    .policies.find({ _id: { $in: bound } }, opts)
    .toArray()
  const payers = await accounts.find({ _id: { $in: bound } }, opts).toArray()
  const trials = await periods
    .find(
      {
        teamId: { $in: bound },
        sourceId: {
          $in: page.flatMap(({ invitation }) =>
            invitation?.teamId ? [trialSource(invitation.id)] : [],
          ),
        },
      },
      opts,
    )
    .toArray()

  return (invite: Invitation): Pick<WaitlistRow, 'status' | 'workspace' | 'period'> => {
    const seat = founderSeat(
      invite,
      workspaces.find((team) => team._id.equals(invite.teamId)),
    )

    if (!seat) return { status: 'review' }
    const { teamId, userId } = seat
    const controls = policies.find((p) => p._id === teamId) ?? emptyPolicy(teamId)
    const workspace = { teamId, revision: controls.revision }
    const account = payers.find((a) => a._id === teamId)
    const trial = trials.find((p) => p.sourceId === trialSource(invite.id) && sameSeat(p, seat))
    const stopped = stoppedGlobally || blocked(controls, userId, tx.now)

    if (!account) {
      const paused =
        stopped ||
        disabled(global, 'enrollment', tx.now) ||
        disabled(controls, 'enrollment', tx.now)

      return { workspace, status: paused ? 'suspended' : 'ready' }
    }
    if (!trial || !sameSeat(account.seat, seat) || account.authority !== 'cloud')
      return { workspace, status: 'review' }
    const period = { start: trial.start.toISOString(), end: trial.end.toISOString() }

    if (trial.end <= tx.now) return { workspace, period, status: 'expired' }

    return {
      workspace,
      period,
      status: stopped || account.suspended || trial.frozen ? 'suspended' : 'active',
    }
  }
}
