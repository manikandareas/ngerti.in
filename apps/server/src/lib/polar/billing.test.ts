import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'

import { order, personal, subscription } from './provider'
import { billingView } from './view'

const seat = { teamId: 'team', userId: 'payer', joinedAt: new Date() }
const base = {
  id: randomUUID(),
  customer_id: randomUUID(),
  customer: { external_id: randomUUID() },
  product_id: personal,
  currency: 'idr',
  created_at: '2026-12-26T00:00:00Z',
  modified_at: null,
}
const plan = subscription.parse({
  ...base,
  checkout_id: randomUUID(),
  amount: 14900000,
  status: 'active',
  recurring_interval: 'month',
  recurring_interval_count: 1,
  current_period_start: base.created_at,
  current_period_end: '2027-01-26T00:00:00Z',
  cancel_at_period_end: false,
  ends_at: null,
})
const paid = order.parse({
  ...base,
  id: randomUUID(),
  subscription_id: plan.id,
  checkout_id: plan.checkout_id,
  status: 'paid',
  paid: true,
  billing_reason: 'subscription_create',
  items: [],
  total_amount: 14900000,
  tax_amount: 1476577,
  net_amount: 13423423,
  platform_fee_amount: 90,
  platform_fee_currency: 'usd',
  refunded_amount: 0,
  refunded_tax_amount: 0,
  next_payment_attempt_at: null,
})
const row = {
  _id: seat.teamId,
  external: base.customer.external_id,
  revision: 1,
  payer: seat,
  beneficiary: seat,
  orders: [paid],
  subscriptions: [plan],
}

test('a renewal keeps both receipts and a failed collection never offers another subscription', () => {
  const end = '2027-02-26T00:00:00Z'
  const renewal = { ...paid, id: randomUUID(), created_at: plan.current_period_end! }
  const updated = {
    ...row,
    orders: [renewal, paid],
    subscriptions: [{ ...plan, current_period_end: end }],
  }

  expect(billingView(updated, false)).toMatchObject({ canCheckout: false, periodEnd: end })
  expect(billingView(updated, false).orders.map((item) => item.id)).toEqual([renewal.id, paid.id])
  expect(
    billingView({ ...row, subscriptions: [{ ...plan, status: 'past_due' }] }, false),
  ).toMatchObject({ status: 'past_due', canCheckout: false, portal: true })
})

test('scheduled cancellation and a full tax-inclusive refund remain independent', () => {
  const view = billingView(
    {
      ...row,
      subscriptions: [{ ...plan, cancel_at_period_end: true }],
      orders: [
        { ...paid, status: 'refunded', refunded_amount: 13423423, refunded_tax_amount: 1476577 },
      ],
    },
    false,
  )

  expect(view).toMatchObject({
    canCheckout: false,
    cancelAtEnd: true,
    periodEnd: plan.current_period_end,
  })
  expect(view.orders[0]?.refunded).toBe(paid.total_amount)
  expect(billingView(null, true).canCheckout).toBe(false)
  expect(subscription.safeParse({ ...plan, amount: 149000 }).success).toBe(false)
})

test('an active subscription alone never confirms the new month', () => {
  const line = {
    amount: 14900000,
    proration: false,
    start_timestamp: plan.current_period_start,
    end_timestamp: plan.current_period_end,
  }
  const delivered = {
    ...row,
    orders: [{ ...paid, items: [line] }],
    delivery: { [paid.id]: 'granted' as const },
  }

  expect(billingView(delivered, false).pending).toBe(false)
  const waiting = {
    ...delivered,
    subscriptions: [
      {
        ...plan,
        current_period_start: plan.current_period_end!,
        current_period_end: '2027-02-26T00:00:00Z',
      },
    ],
  }

  expect(billingView(waiting, false)).toMatchObject({ pending: true, canCheckout: false })
})
