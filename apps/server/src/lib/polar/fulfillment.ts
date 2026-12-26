import { config } from '@/config'
import { polarConfig } from '@/config/polar'
import { grantPersonal } from '@/lib/billing/grants'
import { cloudStore } from '@/lib/billing/records'
import { currentMember, isContact, sameSeat } from '@/lib/entitlements/scope'
import { freezePeriod, reverseUnused } from '@/lib/metering/corrections'

import { eligible, personalAllowance } from './eligibility'
import { price } from './provider'

import type { Billing } from './billing'
import type { Transaction } from '@/lib/billing/storage'

type Order = Billing['orders'][number]
export type Delivery = 'granted' | 'review' | 'held' | 'reversed' | 'expired'

function paidInterval(row: Billing, order: Order, now: Date) {
  const sub = row.subscriptions.find((s) => s.id === order.subscription_id)
  const [line] = order.items

  if (
    !sub ||
    sub.status !== 'active' ||
    !row.checkout ||
    sub.checkout_id !== row.checkout ||
    sub.customer_id !== order.customer_id ||
    !order.paid ||
    order.total_amount !== price ||
    order.net_amount + order.tax_amount !== price ||
    order.net_amount < 0 ||
    order.tax_amount < 0 ||
    (order.billing_reason === 'subscription_create' && order.checkout_id !== row.checkout) ||
    !['subscription_create', 'subscription_cycle'].includes(order.billing_reason) ||
    order.items.length !== 1 ||
    !line ||
    line.proration ||
    line.amount !== price ||
    !line.start_timestamp ||
    !line.end_timestamp
  )
    return null
  const start = new Date(line.start_timestamp)
  const end = new Date(line.end_timestamp)

  if (
    start.getTime() !== Date.parse(sub.current_period_start) ||
    !sub.current_period_end ||
    end.getTime() !== Date.parse(sub.current_period_end) ||
    start > now ||
    end <= now ||
    end <= start ||
    end.getTime() - start.getTime() > 31 * 86400000
  )
    return null

  return { start, end }
}

async function deliver(tx: Transaction, row: Billing, order: Order): Promise<Delivery> {
  const teamId = row._id
  const sourceId = `${polarConfig.actor}:${order.id}`
  const change = {
    transaction: tx,
    teamId,
    actorId: polarConfig.actor,
    key: sourceId,
    reason: 'polar_order',
  }
  const { accounts, periods, buckets } = cloudStore()
  const opts = { session: tx.session }
  const account = await accounts.findOne({ _id: teamId, authority: 'cloud' }, opts)
  const period = await periods.findOne(
    { teamId, source: polarConfig.sandbox ? 'manual' : 'pilot', sourceId },
    opts,
  )

  if (!account) return 'review'
  if (period?.refundId || row.delivery?.[order.id] === 'reversed') return 'reversed'
  const dispute = row.disputed?.includes(order.id)
  const refunded =
    order.status === 'refunded' ||
    order.status === 'partially_refunded' ||
    order.refunded_amount > 0 ||
    order.refunded_tax_amount > 0

  if (dispute || refunded) {
    const full =
      !dispute &&
      order.status === 'refunded' &&
      order.refunded_amount + order.refunded_tax_amount === order.total_amount

    if (!period) return full ? 'reversed' : 'review'
    if (!period.frozen)
      await freezePeriod(change, period._id, account.revision, dispute ? 'dispute' : 'refund')
    if (!full) return 'review'
    if (await buckets.findOne({ periodId: period._id, held: { $gt: 0 } }, opts)) return 'held'
    await reverseUnused(change, period._id, sourceId)

    return 'reversed'
  }
  if (period?.frozen) return 'review'
  if (period) return period.end <= tx.now ? 'expired' : 'granted'
  if (order.items[0]?.end_timestamp && Date.parse(order.items[0].end_timestamp) <= tx.now.getTime())
    return 'expired'
  const interval = paidInterval(row, order, tx.now)

  if (
    !interval ||
    !sameSeat(account.seat, row.beneficiary) ||
    account.suspended ||
    !(await eligible(tx, row.beneficiary, interval.start, interval.end))
  )
    return 'review'
  const payer = await currentMember(tx, row.payer, true)

  if (
    payer.legacy ||
    !sameSeat(row.payer, payer.seat) ||
    !isContact(account, payer.seat, payer.role)
  )
    return 'review'
  if (
    await periods.findOne(
      { teamId, start: { $lt: interval.end }, end: { $gt: interval.start } },
      opts,
    )
  )
    return 'review'
  await grantPersonal(change, {
    beneficiary: row.beneficiary.userId,
    revision: account.revision,
    sourceId,
    ...interval,
    ...personalAllowance,
  })

  return 'granted'
}

export async function fulfill(tx: Transaction, row: Billing) {
  if (
    !config.cloud.payments ||
    !polarConfig.enabled ||
    config.cloud.fixtures !== polarConfig.sandbox
  )
    throw new Error('Polar billing environment mismatch')
  const delivery: Record<string, Delivery> = {}

  for (const item of row.orders) {
    if (
      item.status === 'paid' ||
      item.status.includes('refunded') ||
      row.disputed?.includes(item.id)
    )
      delivery[item.id] = await deliver(tx, row, item)
  }

  return delivery
}
