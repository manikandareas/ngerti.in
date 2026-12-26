import { randomUUID } from 'node:crypto'

import { expect, setSystemTime, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'
import { Webhook } from 'standardwebhooks'

import { config } from '@/config'
import { polarConfig } from '@/config/polar'
import { openAccount } from '@/lib/billing/grants'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction, prepareCloudStorage } from '@/lib/billing/storage'
import { funding } from '@/lib/cloud-admin/funding'
import { emptyPolicy } from '@/lib/cloud-admin/policy'
import { adminStore } from '@/lib/cloud-admin/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { cloudSummary } from '@/lib/entitlements/summary'
import { teams, users } from '@/lib/identity/shared'
import { closeHold, reserve } from '@/lib/metering/holds'
import { CREDIT } from '@/lib/metering/journal'
import { checkLedger } from '@/lib/metering/recovery'
import { waitlist } from '@/lib/waitlist-store'
import { polarWebhooks } from '@/routes/polar-webhook'

import { accounts, openPage, summary } from './billing'
import { personal, price } from './provider'
import { startPolarRecovery } from './recovery'

import type { Billing } from './billing'

const enabled =
  config.cloud.fixtures &&
  config.cloud.payments &&
  polarConfig.token === 'fixture' &&
  /^ngertiin_cloud_test_[a-f0-9]+$/.test(config.mongoDb) &&
  /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(config.mongoUri)

function mockPolar(teamId: string, now: Date, scenario: string) {
  const checkout = randomUUID()
  const external = randomUUID()
  const start = new Date(now.getTime() - 60000).toISOString()
  const end = new Date(now.getTime() + 28 * 86400000).toISOString()
  const base = {
    customer_id: randomUUID(),
    customer: { external_id: external },
    product_id: personal,
    created_at: start,
    modified_at: null,
    currency: 'idr',
    checkout_id: checkout,
  } as const
  const sub = {
    ...base,
    id: randomUUID(),
    status: 'active',
    amount: price,
    recurring_interval: 'month',
    recurring_interval_count: 1,
    current_period_start: start,
    current_period_end: end,
    cancel_at_period_end: false,
    ends_at: null,
  }
  const order = {
    ...base,
    id: randomUUID(),
    subscription_id: sub.id,
    status: 'pending',
    paid: false,
    billing_reason: 'subscription_create',
    total_amount: price,
    tax_amount: 1476577,
    net_amount: 13423423,
    platform_fee_amount: 90,
    platform_fee_currency: 'usd',
    refunded_amount: 0,
    refunded_tax_amount: 0,
    next_payment_attempt_at: null,
    items: [{ proration: false, amount: price, start_timestamp: start, end_timestamp: end }],
  }
  const orders: Billing['orders'] = [order]
  const page = { status: 'open' }
  const provider = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        if (typeof input !== 'string') throw new Error('Expected a URL string')
        const url = new URL(input)

        if (url.origin !== 'https://sandbox-api.polar.sh') throw new Error('Unexpected origin')
        if (scenario === 'trial' && !order.paid) {
          const account = await accounts().findOne({ _id: teamId })

          if (!account) throw new Error('Missing billing account')
          if (url.pathname === '/v1/checkouts/' || url.pathname === `/v1/checkouts/${checkout}`) {
            if (init?.method === 'POST') {
              if (typeof init.body !== 'string') throw new Error('Missing checkout request')
              expect(JSON.parse(init.body)).toMatchObject({
                external_customer_id: account.external,
                allow_trial: false,
                products: [personal],
              })
            }
            Object.assign(base.customer, { external_id: account.external })

            const result = {
              metadata: { attempt: account.creating },
              id: checkout,
              status: page.status,
              expires_at: new Date(Date.now() + 1800000).toISOString(),
              external_customer_id: account.external,
              product_id: personal,
              product: {
                id: personal,
                visibility: 'private',
                is_archived: false,
                recurring_interval: 'month',
                recurring_interval_count: 1,
                trial_interval: null,
              },
              currency: 'idr',
              amount: price,
              allow_trial: false,
              url: 'https://sandbox.polar.sh/checkout/test',
            }

            return Response.json(
              init?.method === 'GET' && url.pathname === '/v1/checkouts/'
                ? { items: [result] }
                : result,
            )
          }

          return Response.json({ items: [], pagination: { max_page: 1 } })
        }
        if (url.searchParams.get('external_customer_id') !== base.customer.external_id)
          throw new Error('Unexpected provider request')

        return Response.json({
          items: url.pathname === '/v1/orders/' ? orders : [sub],
          pagination: { max_page: 1 },
        })
      },
      { preconnect: fetch.preconnect },
    ),
  )
  const signer = new Webhook(polarConfig.secret!)

  async function send(type: string, id: string = randomUUID(), tamper = false) {
    const stamp = new Date()
    const data = type.startsWith('dispute.')
      ? {
          id: randomUUID(),
          order_id: order.id,
          customer: order.customer,
          status: 'needs_response',
        }
      : orders[0]
    const body = JSON.stringify({ type, timestamp: stamp.toISOString(), data })
    const response = await polarWebhooks.request('/', {
      method: 'POST',
      body: tamper ? `${body} ` : body,
      headers: {
        'webhook-id': id,
        'webhook-timestamp': String(Math.floor(stamp.getTime() / 1000)),
        'webhook-signature': signer.sign(id, stamp, body),
      },
    })

    return response.status
  }

  return { checkout, external, end, sub, order, orders, page, provider, send }
}

for (const scenario of ['refund', 'dispute', 'renewal', 'trial'])
  test.skipIf(!enabled)(
    `Polar delivery is scoped and replay-safe during a ${scenario}`,
    async () => {
      await connectDb()
      if (await db().listCollections().hasNext()) throw new Error('Use an empty test database')
      const team = new ObjectId()
      const user = new ObjectId()
      const teamId = team.toHexString()
      const userId = user.toHexString()
      const now = new Date()
      const seat = { teamId, userId, joinedAt: now }
      const { checkout, external, end, sub, order, orders, page, provider, send } = mockPolar(
        teamId,
        now,
        scenario,
      )

      try {
        await prepareCloudStorage()
        await users().insertOne({
          _id: user,
          email: 'sandbox@example.invalid',
          name: 'Test',
          username: 'test',
          avatarURL: '',
          language: 'en',
          createdAt: now,
          updatedAt: now,
        })
        await teams().insertOne({
          _id: team,
          name: 'Test',
          ownerID: user,
          avatarUrl: '',
          contactEmails: [],
          createdAt: now,
          updatedAt: now,
          members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: now }],
        })
        const store = cloudStore()

        if (scenario === 'trial') {
          const owner = new ObjectId()
          const invitationId = randomUUID()

          await users().insertOne({
            _id: owner,
            email: 'owner@example.invalid',
            name: 'Owner',
            username: 'owner',
            avatarURL: '',
            language: 'en',
            createdAt: now,
            updatedAt: now,
          })
          await waitlist().insertOne({
            _id: 'sandbox@example.invalid',
            createdAt: now,
            invitation: {
              id: invitationId,
              expiresAt: new Date(now.getTime() + 86400000),
              activatedAt: now,
              delivery: 'simulated',
              ...seat,
            },
          })
          await cloudTransaction((tx) =>
            funding(
              tx,
              owner.toHexString(),
              emptyPolicy(teamId),
              { action: 'activate_trial', teamId, invitationId },
              {
                teamId,
                actorId: owner.toHexString(),
                transaction: tx,
                key: randomUUID(),
                reason: 'founder_trial',
              },
            ),
          )
          const trial = await store.periods.findOne({ teamId })

          if (!trial) throw new Error('Expected founder trial')
          expect(trial.end.getTime() - trial.start.getTime()).toBe(30 * 86400000)
          expect((await summary(seat))?.canCheckout).toBe(false)
          await expect(openPage(seat, 'checkout')).rejects.toMatchObject({
            code: 'period_conflict',
          })
          setSystemTime(trial.end.getTime() + 1000)
          expect((await summary(seat))?.canCheckout).toBe(true)
          expect((await cloudSummary({ teamId, userId })).meters.map((m) => m.available)).toEqual([
            0, 0,
          ])
          expect(await accounts().countDocuments()).toBe(0)
          expect(provider).not.toHaveBeenCalled()
          expect(await openPage(seat, 'checkout')).toEqual({
            url: 'https://sandbox.polar.sh/checkout/test',
          })
          expect(await summary(seat, true)).toMatchObject({ pending: true, canCheckout: true })
          await accounts().updateOne(
            { _id: teamId },
            { $set: { creating: randomUUID() }, $unset: { checkout: '' } },
          )
          expect(await summary(seat, true)).toMatchObject({ pending: true, canCheckout: true })
          expect((await accounts().findOne({ _id: teamId }))?.checkout).toBe(checkout)
          for (const status of ['expired', 'failed']) {
            page.status = status
            expect(await summary(seat, true)).toMatchObject({
              pending: false,
              canCheckout: true,
              failed: status === 'failed',
            })
            page.status = 'open'
            await openPage(seat, 'checkout')
          }
          page.status = 'succeeded'
          expect(await summary(seat, true)).toMatchObject({ pending: true, canCheckout: false })
          await expect(openPage(seat, 'checkout')).rejects.toThrow()
          expect(await store.periods.countDocuments()).toBe(1)
          const from = trial.end.toISOString()
          const to = new Date(trial.end.getTime() + 30 * 86400000).toISOString()

          Object.assign(sub, { current_period_start: from, current_period_end: to })
          Object.assign(order, {
            status: 'paid',
            paid: true,
            items: [{ proration: false, amount: price, start_timestamp: from, end_timestamp: to }],
          })
        } else {
          await openAccount(
            { teamId, actorId: 'fixture', key: randomUUID(), reason: 'test' },
            userId,
          )
          await store.accounts.updateOne({ _id: teamId }, { $set: { seat } })
          await accounts().insertOne({
            _id: teamId,
            external,
            payer: seat,
            beneficiary: seat,
            checkout,
            revision: 0,
            orders: [],
            subscriptions: [],
          })
        }
        if (scenario === 'trial') {
          expect(await send('order.paid')).toBe(204)
          expect(await send('order.paid')).toBe(204)
          expect(await store.periods.countDocuments()).toBe(2)
          expect(
            (await cloudSummary({ teamId, userId })).meters
              .map((m) => m.available)
              .sort((a, b) => a - b),
          ).toEqual([216000, 150 * CREDIT])
          await checkLedger()

          return
        }
        expect(await send('order.paid', randomUUID(), true)).toBe(401)
        expect(await send('order.paid')).toBe(204)
        expect(await store.periods.countDocuments()).toBe(0)
        order.paid = true
        order.status = 'paid'
        sub.checkout_id = randomUUID()
        expect(await send('order.paid')).toBe(204)
        expect(await store.periods.countDocuments()).toBe(0)
        sub.checkout_id = checkout
        if (scenario === 'renewal') {
          const { policies } = adminStore()

          await policies.updateOne(
            { _id: teamId },
            { $set: { 'stops.enrollment': 'test' }, $setOnInsert: { revision: 0 } },
            { upsert: true },
          )
          expect(await send('order.paid')).toBe(204)
          expect((await summary(seat))?.orders[0]?.delivery).toBe('review')
          expect(await store.periods.countDocuments()).toBe(0)
          await policies.updateOne({ _id: teamId }, { $unset: { 'stops.enrollment': '' } })
        }
        const eventId = randomUUID()

        expect(
          await Promise.all([send('order.paid', eventId), send('subscription.cycled')]),
        ).toEqual([204, 204])
        expect(await send('order.paid', eventId)).toBe(204)
        const period = await store.periods.findOne({ teamId })

        if (!period) throw new Error('Missing grant')
        expect(await store.periods.countDocuments()).toBe(1)
        expect(await store.journal.countDocuments({ kind: 'grant' })).toBe(2)
        expect(
          (await cloudSummary({ teamId, userId })).meters
            .map((m) => m.available)
            .sort((a, b) => a - b),
        ).toEqual([216000, 150 * CREDIT])
        if (scenario === 'renewal') {
          const nextStart = Date.parse(end)
          const nextEnd = new Date(nextStart + 30 * 86400000).toISOString()

          setSystemTime(nextStart + 1000)
          const next = {
            ...order,
            id: randomUUID(),
            created_at: end,
            status: 'pending',
            paid: false,
            billing_reason: 'subscription_cycle',
            checkout_id: null,
            next_payment_attempt_at: new Date(nextStart + 86400000).toISOString(),
            items: [
              { proration: false, amount: price, start_timestamp: end, end_timestamp: nextEnd },
            ],
          }

          orders.unshift(next)
          Object.assign(sub, {
            current_period_start: end,
            current_period_end: nextEnd,
            status: 'past_due',
          })
          expect(await send('subscription.past_due')).toBe(204)
          expect(await summary(seat)).toMatchObject({ status: 'past_due', canCheckout: false })
          expect((await summary(seat))?.orders[0]?.retry).toBe(next.next_payment_attempt_at)
          expect(await store.periods.countDocuments()).toBe(1)
          expect((await cloudSummary({ teamId, userId })).meters.map((m) => m.available)).toEqual([
            0, 0,
          ])
          Object.assign(next, { status: 'paid', paid: true, next_payment_attempt_at: null })
          expect(await send('order.paid')).toBe(204)
          expect(await store.periods.countDocuments()).toBe(1)
          Object.assign(sub, { status: 'active' })
          expect(await send('subscription.active')).toBe(204)
          expect(await send('order.paid')).toBe(204)
          expect(await store.periods.countDocuments()).toBe(2)
          expect(await store.journal.countDocuments({ kind: 'grant' })).toBe(4)
          expect(
            (await cloudSummary({ teamId, userId })).meters
              .map((m) => m.available)
              .sort((a, b) => a - b),
          ).toEqual([216000, 150 * CREDIT])
          expect((await summary(seat))?.orders.map((o) => o.delivery)).toEqual([
            'granted',
            'expired',
          ])
          await checkLedger()

          return
        }
        sub.cancel_at_period_end = true
        await send('subscription.canceled')
        expect((await summary(seat))?.cancelAtEnd).toBe(true)
        if (scenario === 'dispute') {
          expect(await send('dispute.created')).toBe(204)
          expect(await send('order.paid')).toBe(204)
          expect((await store.periods.findOne({ teamId }))?.frozen).toBe('dispute')
          expect((await summary(seat))?.orders[0]?.delivery).toBe('review')
          expect(await store.journal.countDocuments({ kind: 'refund' })).toBe(0)
          await checkLedger()

          return
        }
        const hold = await cloudTransaction((tx) =>
          reserve(tx, period, {
            operationId: randomUUID(),
            amount: 20,
            unit: 'computer_seconds',
            generation: 0,
            fence: 0,
            deadline: new Date(tx.now.getTime() + 60000),
          }),
        )

        order.status = 'partially_refunded'
        order.refunded_amount = 100
        expect(await send('order.refunded')).toBe(204)
        expect((await summary(seat))?.orders[0]?.delivery).toBe('review')
        expect((await store.periods.findOne({ teamId }))?.frozen).toBe('refund')
        order.status = 'refunded'
        order.refunded_amount = price - order.tax_amount
        order.refunded_tax_amount = order.tax_amount
        expect(await send('order.refunded')).toBe(204)
        expect((await summary(seat))?.orders[0]?.delivery).toBe('held')
        expect(
          (await cloudSummary({ teamId, userId })).meters.every((m) => m.available === 0),
        ).toBe(true)
        await cloudTransaction((tx) => closeHold(tx, hold, { kind: 'released' }))
        const stop = startPolarRecovery()

        try {
          const deadline = Date.now() + 10000

          while (
            Date.now() < deadline &&
            !(await store.periods.findOne({ teamId, refundId: { $exists: true } }))
          ) {
            await Bun.sleep(50)
          }
        } finally {
          await stop()
        }
        expect(await send('order.paid')).toBe(204)
        expect((await summary(seat))?.orders[0]?.delivery).toBe('reversed')
        expect(await store.journal.countDocuments({ kind: 'refund' })).toBe(2)
        await checkLedger()
      } finally {
        if (scenario === 'renewal' || scenario === 'trial') setSystemTime()
        provider.mockRestore()
        await db().dropDatabase()
        await closeDb()
      }
    },
  )
