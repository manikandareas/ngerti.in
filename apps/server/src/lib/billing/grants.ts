import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { requireBudget } from '@/lib/cloud-admin/budget'
import { admission } from '@/lib/cloud-admin/policy'
import {
  assertCloudAuthority,
  currentContact,
  currentMember,
  sameSeat,
  stale,
  unavailable,
} from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { CREDIT, grantBucket, MAX_CREDITS, MAX_SECONDS, quantity } from '@/lib/metering/journal'

import { emit, mutate } from './mutation'
import { cloudStore } from './records'

import type { Change } from './mutation'
import type { Account, Period } from './records'
import type { Transaction } from './storage'

export async function accountForUpdate(tx: Transaction, teamId: string, revision: number) {
  const account = await cloudStore().accounts.findOne({ _id: teamId }, { session: tx.session })

  if (account?.authority !== 'cloud') throw unavailable()
  if (account.revision !== revision) throw stale()

  return account
}

export async function saveAccount(tx: Transaction, account: Account) {
  const revision = account.revision++
  const result = await cloudStore().accounts.replaceOne({ _id: account._id, revision }, account, {
    session: tx.session,
  })

  if (!result.matchedCount) throw stale()
}

// Internal operator flow only. No customer, team administrator or legacy
// subscription can mint an account or grant through a workspace route.
export function openAccount(change: Change, contactId: string) {
  assertCloudAuthority()

  return mutate(change, 'open', [contactId], async (tx) => {
    const { teamId } = change
    const { role, legacy, seat } = await currentMember(tx, { teamId, userId: contactId }, true)

    if (legacy || role !== 'ADMINISTRATOR')
      throw new AppError(409, 'billing_authority_conflict', 'Review billing ownership first')
    await cloudStore().accounts.insertOne(
      {
        _id: teamId,
        authority: 'cloud',
        contactId,
        contactJoinedAt: seat.joinedAt,
        revision: 1,
        suspended: false,
        generation: 0,
        fence: 0,
      },
      { session: tx.session },
    )

    return { id: teamId, revision: 1 }
  })
}

type Grant = {
  beneficiary: string
  revision: number
  sourceId: string
  start: Date
  end: Date
  credits: number
  seconds: number
  unlimitedAI?: boolean
  unlimitedComputer?: boolean
}

export function grantPersonal(change: Change, input: Grant) {
  assertCloudAuthority()
  const { beneficiary, revision, sourceId, start, end, credits, seconds } = input
  const unlimited = input.unlimitedAI || input.unlimitedComputer

  quantity(credits, MAX_CREDITS)
  quantity(seconds, MAX_SECONDS)
  if (
    !/^[a-zA-Z0-9._:-]{1,128}$/.test(sourceId) ||
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end <= start ||
    end.getTime() - start.getTime() > 31 * 86_400_000 ||
    !(credits || seconds || unlimited) ||
    (input.unlimitedAI && credits > 0) ||
    (input.unlimitedComputer && seconds > 0)
  )
    throw new AppError(400, 'invalid_grant', 'Choose a valid Personal grant and service period')

  return mutate(
    change,
    'grant',
    [
      beneficiary,
      revision,
      sourceId,
      start,
      end,
      credits,
      seconds,
      ...(unlimited ? [Boolean(input.unlimitedAI), Boolean(input.unlimitedComputer)] : []),
    ],
    async (tx) => {
      const { session, now } = tx
      const { teamId } = change
      const { seat, legacy } = await currentMember(tx, { teamId, userId: beneficiary }, true)
      const account = await accountForUpdate(tx, teamId, revision)

      if (
        legacy ||
        account.suspended ||
        config.cloud.loginInvite ||
        !config.cloud.enrollment ||
        end <= now ||
        !(await currentContact(tx, account))
      )
        throw unavailable()
      await admission(tx, seat, 'enrollment', 'manual_grant')
      await requireBudget(tx, { start, end, ai: credits * CREDIT, seconds })
      if (account.seat && !sameSeat(account.seat, seat)) throw stale()
      const { periods, requests } = cloudStore()

      if (await periods.findOne({ teamId, start: { $lt: end }, end: { $gt: start } }, { session }))
        throw new AppError(409, 'period_conflict', 'This service interval is already funded')
      const period: Period = {
        ...seat,
        _id: randomUUID(),
        start,
        end,
        source: config.cloud.fixtures ? 'manual' : 'pilot',
        sourceId,
        plan: 'personal-v1',
        tariff: 'flash-v1',
      }

      account.seat = seat
      await saveAccount(tx, account)
      await periods.insertOne(period, { session })
      await grantBucket(tx, period, 'ai_nano_usd', credits * CREDIT, input.unlimitedAI)
      await grantBucket(tx, period, 'computer_seconds', seconds, input.unlimitedComputer)
      await requests.updateMany(
        { teamId, state: 'pending' },
        { $set: { state: 'stale' } },
        { session },
      )
      await emit(tx, seat, 'grant', period._id)

      return { id: period._id, revision: account.revision }
    },
  )
}
