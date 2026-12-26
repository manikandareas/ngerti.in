import { randomUUID } from 'node:crypto'

import { expect, setSystemTime, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'
import { Webhook } from 'standardwebhooks'

import { config } from '@/config'
import { polarSandbox } from '@/config/polar'
import { openAccount } from '@/lib/billing/grants'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction, prepareCloudStorage } from '@/lib/billing/storage'
import { closeDb, connectDb, db } from '@/lib/db'
import { cloudSummary } from '@/lib/entitlements/summary'
import { teams, users } from '@/lib/identity/shared'
import { closeHold, reserve } from '@/lib/metering/holds'
import { CREDIT } from '@/lib/metering/journal'
import { checkLedger } from '@/lib/metering/recovery'
import { polarWebhooks } from '@/routes/polar-webhook'

import { accounts, summary } from './billing'
import { personal, price } from './provider'
import { startPolarRecovery } from './recovery'

import type { Billing } from './billing'

const enabled =
  config.cloud.fixtures &&
  config.cloud.payments &&
  polarSandbox.token === 'fixture' &&
  /^ngertiin_cloud_test_[a-f0-9]+$/.test(config.mongoDb) &&
  /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(config.mongoUri)

for (const scenario of ['refund', 'dispute', 'renewal'])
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
      const provider = spyOn(globalThis, 'fetch').mockImplementation(
        Object.assign(
          async (input: Parameters<typeof fetch>[0]) => {
            if (typeof input !== 'string') throw new Error('Expected a URL string')
            const url = new URL(input)

            if (
              url.origin !== 'https://sandbox-api.polar.sh' ||
              url.searchParams.get('external_customer_id') !== external
            )
              throw new Error('Unexpected provider request')

            return Response.json({
              items: url.pathname === '/v1/orders/' ? orders : [sub],
              pagination: { max_page: 1 },
            })
          },
          { preconnect: fetch.preconnect },
        ),
      )
      const signer = new Webhook(polarSandbox.secret!)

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
        await openAccount({ teamId, actorId: 'fixture', key: randomUUID(), reason: 'test' }, userId)
        const store = cloudStore()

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
        expect(await send('order.paid', randomUUID(), true)).toBe(401)
        expect(await send('order.paid')).toBe(204)
        expect(await store.periods.countDocuments()).toBe(0)
        order.paid = true
        order.status = 'paid'
        sub.checkout_id = randomUUID()
        expect(await send('order.paid')).toBe(204)
        expect(await store.periods.countDocuments()).toBe(0)
        sub.checkout_id = checkout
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
        if (scenario === 'renewal') setSystemTime()
        provider.mockRestore()
        await db().dropDatabase()
        await closeDb()
      }
    },
  )
