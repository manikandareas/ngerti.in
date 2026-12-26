import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { config } from '@/config'
import { polarConfig } from '@/config/polar'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { db } from '@/lib/db'
import { currentMember, isContact, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { eligible } from './eligibility'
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
import { active, awaitingOrder, billingView, unfinishedCheckout } from './view'

import type { Delivery } from './fulfillment'
import type { Member, Seat } from '@/lib/billing/records'
import type { UpdateFilter } from 'mongodb'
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
  processing?: boolean
  creating?: string
  failed?: boolean
  subscriptions: z.infer<typeof subscription>[]
  orders: z.infer<typeof order>[]
}

export const accounts = () => db().collection<Billing>(polarConfig.accounts)

async function scope(member: Member, create = false, expires?: Date) {
  if (!config.cloud.payments || !polarConfig.enabled) return null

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
      account.suspended || Boolean(funded) || !(await eligible(tx, recipient.seat, expires))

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

// Recover a missed checkout webhook, including a create response lost during restart.
async function syncCheckout(
  row: Billing,
  subscriptions: Billing['subscriptions'],
): Promise<UpdateFilter<Billing> | undefined> {
  const id = unfinishedCheckout({ ...row, subscriptions })
  let page

  if (row.creating) page = await recoverCheckout(row.external, row.creating)
  else if (id) page = await readCheckout(id)

  if (!page) return
  if (page.external_customer_id !== row.external || (!row.creating && page.id !== row.checkout))
    throw stale()
  const terminal = page.status === 'expired' || page.status === 'failed'
  const processing = page.status !== 'open'

  if (!terminal && !row.creating && Boolean(row.processing) === processing) return

  return terminal
    ? {
        $set: { failed: page.status === 'failed' },
        $unset: { checkout: '', creating: '', processing: '' },
      }
    : {
        $set: { checkout: page.id, processing },
        $unset: { creating: '', failed: '' },
      }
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
  const checkout = await syncCheckout(row, subscriptions)
  const current = await cloudTransaction(async (tx) => {
    const filter = { _id: row._id, external: row.external, revision: row.revision }
    const latest = checkout
      ? await accounts().findOneAndUpdate(filter, checkout, {
          session: tx.session,
          returnDocument: 'after',
        })
      : await accounts().findOne(filter, { session: tx.session })

    if (!latest) return null
    const delivery = await fulfill(tx, { ...latest, subscriptions, orders })

    if (
      !checkout &&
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
    const retrySoon =
      current.creating ||
      (current.processing && unfinishedCheckout(current)) ||
      awaitingOrder(current) ||
      Object.values(current.delivery ?? {}).includes('held')

    await accounts().updateOne(
      { _id: current._id, revision: current.revision },
      { $set: { nextSync: new Date(Date.now() + (retrySoon ? 30_000 : 15 * 60_000)) } },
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
  if (row.creating)
    throw new AppError(409, 'checkout_pending', 'Waiting for Polar checkout confirmation')
  if (row.checkout) {
    const existing = await readCheckout(row.checkout)

    if (existing.external_customer_id !== row.external) throw stale()
    if (existing.status === 'open' && Date.parse(existing.expires_at) > Date.now()) {
      if (
        (await scope(member, true, new Date(existing.expires_at)))?.row?.external !== row.external
      )
        throw unavailable()

      return { url: existing.url }
    }
    if (
      !['expired', 'failed', 'succeeded'].includes(existing.status) ||
      (existing.status === 'succeeded' &&
        !row.subscriptions.some((s) => s.checkout_id === existing.id))
    )
      throw stale()
  }

  return startCheckout(member, row)
}

async function startCheckout(member: Member, row: Billing) {
  const creating = randomUUID()
  const claimed = await accounts().updateOne(
    { _id: row._id, revision: row.revision, creating: { $exists: false } },
    { $set: { creating }, $unset: { failed: '', processing: '' }, $inc: { revision: 1 } },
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
  const fresh = await scope(member, true, new Date(result.expires_at))

  if (fresh?.row?.checkout !== result.id || active(fresh.row)) throw stale()

  return { url: result.url }
}
