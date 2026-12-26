import { polarConfig } from '@/config/polar'

import type { Billing } from './billing'

const closed = new Set(['canceled', 'incomplete_expired', 'trial_ended'])

export const active = (row: Billing) => row.subscriptions.find((item) => !closed.has(item.status))

export function unfinishedCheckout(row: Billing) {
  const id = row.checkout

  if (!id || active(row) || row.subscriptions.some((s) => s.checkout_id === id)) return

  return id
}

// A subscription can advance before Polar issues its next order.
export function awaitingOrder(row: Billing) {
  const sub = active(row)

  if (sub?.status !== 'active') return false

  return !row.orders.some(
    (order) =>
      order.subscription_id === sub.id &&
      row.delivery?.[order.id] &&
      order.items.some(
        (line) =>
          line.start_timestamp &&
          Date.parse(line.start_timestamp) === Date.parse(sub.current_period_start),
      ),
  )
}

export function billingView(row: Billing | null, suspended: boolean) {
  const current = row && active(row)
  const sub = current ?? row?.subscriptions[0]
  const unfinished = Boolean(row && unfinishedCheckout(row))
  const processing = Boolean(row?.creating || (unfinished && row?.processing))

  return {
    sandbox: polarConfig.sandbox,
    canCheckout:
      !suspended &&
      !processing &&
      !current &&
      !row?.disputed?.length &&
      !Object.values(row?.delivery ?? {}).includes('review'),
    pending: processing || unfinished || Boolean(row && awaitingOrder(row)),
    failed: Boolean(row?.failed && !current),
    portal: Boolean(sub ?? row?.orders.length),
    status: sub?.status ?? null,
    cancelAtEnd: sub?.cancel_at_period_end ?? false,
    periodEnd: sub?.ends_at ?? sub?.current_period_end ?? null,
    orders:
      row?.orders.map((item) => ({
        id: item.id,
        delivery: row.delivery?.[item.id],
        date: item.created_at,
        status: item.status,
        total: item.total_amount,
        tax: item.tax_amount,
        refunded: item.refunded_amount + item.refunded_tax_amount,
        receipt: item.receipt_number,
        retry: item.next_payment_attempt_at,
      })) ?? [],
  }
}
