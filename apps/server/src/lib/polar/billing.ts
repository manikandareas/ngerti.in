import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { config } from '@/config'
import { polarSandbox } from '@/config/polar'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { db } from '@/lib/db'
import { currentMember, isContact, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { fulfill } from './fulfillment'
import {
  createCheckout,
  listBilling,
  order,
  portal,
  readCheckout,
  recoverCheckout,
  subscription,
} from './provider'

import type { Delivery } from './fulfillment'
import type { Member, Seat } from '@/lib/billing/records'
import type { z } from 'zod'

export type Billing = {
  nextSync?: Date
  disputed?: string[]
  delivery?: Record<string, Delivery>
  _id: string
  payer: Seat
  beneficiary: Seat
  external: string
  revision: number
  checkout?: string
  creating?: string
  failed?: boolean
  subscriptions: z.infer<typeof subscription>[]
  orders: z.infer<typeof order>[]
}

export const accounts = () => db().collection<Billing>('polarSandboxAccounts')
const closed = new Set(['canceled', 'incomplete_expired', 'trial_ended'])
const active = (row: Billing) => row.subscriptions.find((item) => !closed.has(item.status))

async function scope(member: Member, create = false) {
  if (!config.cloud.payments || !polarSandbox.enabled) return null

  return cloudTransaction(async (tx) => {
    const { teamId } = member
    const { session } = tx
    const account = await cloudStore().accounts.findOne({ _id: teamId }, { session })
    const payer = await currentMember(tx, member)

    if (
      account?.authority !== 'cloud' ||
      !account.seat ||
      payer.legacy ||
      !isContact(account, payer.seat, payer.role)
    )
      return null
    const recipient = await currentMember(tx, account.seat)

    if (!sameSeat(account.seat, recipient.seat)) return null
    const row = await accounts().findOne({ _id: teamId }, { session })

    if (row && (!sameSeat(row.payer, payer.seat) || !sameSeat(row.beneficiary, recipient.seat)))
      return null
    const funded = await cloudStore().periods.findOne({ teamId, end: { $gt: tx.now } }, { session })
    const suspended =
      account.suspended || config.cloud.stopped || !config.cloud.enrollment || Boolean(funded)

    if (create && suspended)
      throw new AppError(409, 'period_conflict', 'Checkout requires an unfunded period')
    if (create && !row) {
      const fresh: Billing = {
        _id: teamId,
        payer: payer.seat,
        beneficiary: recipient.seat,
        external: randomUUID(),
        revision: 0,
        subscriptions: [],
        orders: [],
      }

      await accounts().insertOne(fresh, { session })

      return { row: fresh, suspended: false }
    }

    return { row, suspended }
  })
}

// Fetch current provider state instead of applying potentially reordered event payloads.
export async function reconcile(row: Billing, retries = 3): Promise<Billing> {
  const [subscriptions, orders] = await Promise.all([
    listBilling('subscriptions', subscription, row.external),
    listBilling('orders', order, row.external),
  ])
  const customers = new Set(
    [...subscriptions, ...orders, ...row.orders, ...row.subscriptions].map(
      (item) => item.customer_id,
    ),
  )

  if (customers.size > 1) throw stale()
  // A partial provider response must never erase receipts or reopen checkout.
  const snapshots = new Map([...orders, ...subscriptions].map((item) => [item.id, item]))

  for (const previous of [...row.orders, ...row.subscriptions]) {
    const current = snapshots.get(previous.id)

    if (
      !current ||
      Date.parse(current.modified_at ?? current.created_at) <
        Date.parse(previous.modified_at ?? previous.created_at)
    )
      throw stale()
  }
  const current = await cloudTransaction(async (tx) => {
    const filter = { _id: row._id, external: row.external, revision: row.revision }
    const latest = await accounts().findOne(filter, { session: tx.session })

    if (!latest) return null
    const delivery = await fulfill(tx, { ...latest, subscriptions, orders })

    if (
      isDeepStrictEqual(latest.orders, orders) &&
      isDeepStrictEqual(latest.subscriptions, subscriptions) &&
      isDeepStrictEqual(latest.delivery, delivery)
    )
      return latest

    return accounts().findOneAndUpdate(
      filter,
      { $set: { subscriptions, orders, delivery }, $inc: { revision: 1 } },
      { returnDocument: 'after', session: tx.session },
    )
  })

  if (current) {
    const held = Object.values(current.delivery ?? {}).includes('held')

    await accounts().updateOne(
      { _id: current._id, revision: current.revision },
      { $set: { nextSync: new Date(Date.now() + (held ? 30_000 : 15 * 60_000)) } },
    )

    return current
  }
  // Concurrent deliveries can finish in reverse order. Re-read Polar before writing again.
  const newer = await accounts().findOne({ _id: row._id, external: row.external })

  if (!newer || !retries) throw stale()

  return reconcile(newer, retries - 1)
}

export async function summary(member: Member, refresh = false) {
  const context = await scope(member)

  if (!context) return null
  let row = context.row

  if (refresh && row) {
    row = await reconcile(row)
    if ((await scope(member))?.row?.external !== row.external) throw unavailable()
  }

  return billingView(row, context.suspended || config.cloud.stopped)
}

export function billingView(row: Billing | null, suspended: boolean) {
  const current = row && active(row)
  const sub = current ?? row?.subscriptions[0]

  return {
    canCheckout:
      !suspended &&
      !current &&
      !row?.disputed?.length &&
      !Object.values(row?.delivery ?? {}).includes('review'),
    pending: Boolean((row?.checkout ?? row?.creating) && !sub),
    failed: Boolean(row?.failed && !sub),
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

export async function openPage(member: Member, action: 'checkout' | 'portal') {
  const current = await scope(member, action === 'checkout')

  if (!current?.row) throw unavailable()
  const row = await reconcile(current.row)

  if (action === 'portal') {
    const customer = row.subscriptions[0]?.customer_id ?? row.orders[0]?.customer_id

    if (!customer) throw unavailable()
    const result = await portal(customer)

    if ((await scope(member))?.row?.external !== row.external) throw unavailable()

    return result
  }
  if (active(row) || row.disputed?.length || Object.values(row.delivery ?? {}).includes('review'))
    throw stale()

  return checkoutPage(member, row)
}

async function checkoutPage(member: Member, row: Billing) {
  if (row.creating) {
    const found = await recoverCheckout(row.external, row.creating)

    if (!found)
      throw new AppError(409, 'checkout_pending', 'Waiting for Polar checkout confirmation')
    const recovered = await accounts().findOneAndUpdate(
      { _id: row._id, creating: row.creating },
      { $set: { checkout: found.id }, $unset: { creating: '' }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    )

    if (!recovered || active(recovered)) throw stale()
    row = recovered
  }
  if (row.checkout) {
    const existing = await readCheckout(row.checkout)

    if (existing.external_customer_id !== row.external) throw stale()
    if (existing.status === 'open' && Date.parse(existing.expires_at) > Date.now()) {
      if ((await scope(member, true))?.row?.external !== row.external) throw unavailable()

      return { url: existing.url }
    }
    if (
      !['expired', 'failed', 'succeeded'].includes(existing.status) ||
      (existing.status === 'succeeded' && !row.subscriptions.length)
    )
      throw stale()
  }

  return startCheckout(member, row)
}

async function startCheckout(member: Member, row: Billing) {
  const creating = randomUUID()
  const claimed = await accounts().updateOne(
    { _id: row._id, revision: row.revision, creating: { $exists: false } },
    { $set: { creating }, $unset: { failed: '' } },
  )

  if (!claimed.matchedCount)
    throw new AppError(409, 'checkout_pending', 'Check the pending checkout')
  // Keep the claim on an ambiguous network failure. A signed checkout event can recover it.
  const result = await createCheckout(row.external, creating)

  if (result.external_customer_id !== row.external || result.status !== 'open') throw stale()
  await accounts().updateOne(
    { _id: row._id, creating },
    {
      $set: { checkout: result.id },
      $unset: { creating: '' },
      $inc: { revision: 1 },
    },
  )
  const fresh = await scope(member, true)

  if (fresh?.row?.checkout !== result.id || active(fresh.row)) throw stale()

  return { url: result.url }
}
