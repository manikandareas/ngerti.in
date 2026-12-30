import { config } from '@/config'
import { accountForUpdate } from '@/lib/billing/grants'
import { emit } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import {
  activePeriod,
  assertCloudAuthority,
  currentContact,
  currentMember,
  sameSeat,
  stale,
  unavailable,
} from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { CREDIT, finiteIncluded, post } from '@/lib/metering/journal'

import { invalid } from './audit'
import { requireBudget } from './budget'
import { admission, allowance } from './policy'

import type { Command } from './contract'
import type { Policy } from './store'
import type { Account, Bucket, Period } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Adjustment = Extract<Command, { action: 'adjust_allowance' }>
type Grant = Extract<Command, { action: 'grant' }>

export const limitConflict = () =>
  new AppError(409, 'allowance_limited', 'Review the custom limits before changing the allowance')

export function checkAmounts(c: Adjustment | Grant, p: Policy, balances: Bucket[] = []) {
  if ((c.unlimitedAI && c.credits) || (c.unlimitedComputer && c.seconds)) throw invalid()
  if (!p.limits) return
  const included = (unit: Bucket['unit']) => {
    const bucket = balances.find((b) => b.unit === unit)

    return bucket ? finiteIncluded(bucket) : 0
  }

  if (
    c.unlimitedAI ||
    c.unlimitedComputer ||
    (c.credits && included('ai_nano_usd') + c.credits * CREDIT > p.limits.ai_nano_usd) ||
    (c.seconds && included('computer_seconds') + c.seconds > p.limits.computer_seconds)
  )
    throw limitConflict()
}

async function changeMeter(
  tx: Transaction,
  bucket: Bucket,
  amount: number,
  unlimited: boolean,
  operationId: string,
) {
  if (!amount && unlimited === Boolean(bucket.unlimited)) return
  if (unlimited) bucket.unlimited = true
  else delete bucket.unlimited
  if (amount) {
    await post(tx, bucket, {
      kind: 'grant',
      operationId,
      amount,
      sourceId: `operator-${operationId}`,
    })

    return
  }
  const revision = bucket.revision++
  const saved = await cloudStore().buckets.replaceOne({ _id: bucket._id, revision }, bucket, {
    session: tx.session,
  })

  if (!saved.matchedCount) throw stale()
}

export function describeAllowance(
  credits: number,
  seconds: number,
  unlimitedAI = false,
  unlimitedComputer = false,
) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const time = [
    hours && `${String(hours)}h`,
    minutes && `${String(minutes)}m`,
    rest && `${String(rest)}s`,
  ]
    .filter(Boolean)
    .join(' ')

  return [
    unlimitedAI ? 'Unlimited AI' : `${String(credits)} credits`,
    unlimitedComputer ? 'Unlimited Computer' : `${time || '0s'} Computer`,
  ].join(', ')
}

async function authorizeIncrease(
  tx: Transaction,
  account: Account,
  period: Period,
  ai: number,
  seconds: number,
) {
  assertCloudAuthority()
  if (
    account.suspended ||
    !config.cloud.enrollment ||
    config.cloud.loginInvite ||
    !(await currentContact(tx, account))
  )
    throw unavailable()
  await admission(tx, period, 'enrollment', 'manual_grant')
  await requireBudget(tx, { ai, seconds, start: tx.now, end: period.end })
}

async function adjustmentTarget(tx: Transaction, c: Adjustment) {
  const { teamId, userId, periodId } = c
  const account = await accountForUpdate(tx, teamId, c.accountRevision)
  const { seat, legacy } = await currentMember(tx, { teamId, userId }, true)
  const period = await activePeriod(tx, seat)

  if (
    !sameSeat(account.seat, seat) ||
    period?._id !== periodId ||
    period.frozen ||
    period.source !== (config.cloud.fixtures ? 'manual' : 'pilot') ||
    legacy
  )
    throw stale()
  const balances = await cloudStore()
    .buckets.find({ teamId, userId, periodId }, { session: tx.session })
    .toArray()
  const ai = balances.find((b) => b.unit === 'ai_nano_usd')
  const computer = balances.find((b) => b.unit === 'computer_seconds')

  if (!ai || !computer || balances.length !== 2) throw stale()

  return { seat, account, period, ai, computer }
}

// A top-up keeps the current seat, period, live Computer and account revision.
// The owner's policy revision fences competing edits, while reservations can
// settle against the same bucket without being overwritten.
export async function adjustAllowance(
  tx: Transaction,
  p: Policy,
  c: Adjustment,
  operationId: string,
) {
  const { userId, periodId, credits, seconds, unlimitedAI, unlimitedComputer } = c
  const { seat, account, period, ai, computer } = await adjustmentTarget(tx, c)

  checkAmounts(c, p, [ai, computer])
  const add = credits * CREDIT

  if (
    add ||
    seconds ||
    (unlimitedAI && !ai.unlimited) ||
    (unlimitedComputer && !computer.unlimited)
  ) {
    await authorizeIncrease(tx, account, period, add, seconds)
  } else if (
    unlimitedAI === Boolean(ai.unlimited) &&
    unlimitedComputer === Boolean(computer.unlimited)
  ) {
    throw invalid()
  }
  const describe = () =>
    describeAllowance(
      allowance(ai, p) / CREDIT,
      allowance(computer, p),
      ai.unlimited,
      computer.unlimited,
    )
  const before = describe()

  await changeMeter(tx, ai, add, unlimitedAI, operationId)
  await changeMeter(tx, computer, seconds, unlimitedComputer, operationId)
  await emit(tx, seat, 'grant', periodId)

  return { subject: userId, before, after: describe() }
}
