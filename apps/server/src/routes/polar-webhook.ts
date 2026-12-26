import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { Webhook } from 'standardwebhooks'
import { z } from 'zod'

import { config } from '@/config'
import { polarSandbox } from '@/config/polar'
import { db } from '@/lib/db'
import { isCloud } from '@/lib/instance/cloud'
import { accounts, reconcile } from '@/lib/polar/billing'
import { personal } from '@/lib/polar/provider'

const event = z.object({
  type: z.string(),
  timestamp: z.string().datetime({ offset: true }),
  data: z.object({
    id: z.string().uuid(),
    product_id: z.string().nullish(),
    external_customer_id: z.string().nullish(),
    customer: z.object({ external_id: z.string().nullish() }).nullish(),
    metadata: z.object({ attempt: z.string().optional() }).nullish(),
    order_id: z.string().nullish(),
    status: z.string().optional(),
  }),
})

export const polarWebhooks = new Hono()
polarWebhooks.post('/', bodyLimit({ maxSize: 1024 * 1024 }), async (c) => {
  const { enabled, secret } = polarSandbox

  if (!config.cloud.payments || !isCloud() || !enabled || !secret) return c.body(null, 404)
  const headers = c.req.header()
  const id = headers['webhook-id']

  if (!id || id.length > 200) return c.body(null, 400)
  let payload: unknown

  try {
    payload = new Webhook(secret).verify(await c.req.text(), headers)
  } catch {
    return c.body(null, 401)
  }
  const parsed = event.safeParse(payload)

  if (!parsed.success) return c.body(null, 400)
  const { type, timestamp, data } = parsed.data

  if (data.product_id && data.product_id !== personal) return c.body(null, 204)
  const events = db().collection<{ _id: string }>('polarSandboxEvents')

  if (await events.findOne({ _id: id })) return c.body(null, 204)
  const external = data.external_customer_id ?? data.customer?.external_id

  if (!external && !data.order_id) return c.body(null, 204)
  const match = external ? { external } : { 'orders.id': data.order_id }
  const row =
    type.startsWith('dispute.') && data.order_id
      ? await accounts().findOneAndUpdate(
          match,
          { $addToSet: { disputed: data.order_id }, $inc: { revision: 1 } },
          { returnDocument: 'after' },
        )
      : await accounts().findOne(match)

  if (!row) return c.body(null, data.order_id ? 503 : 204)
  if (type.startsWith('checkout.')) {
    if (data.product_id !== personal) return c.body(null, 204)
    await checkoutEvent(row._id, parsed.data)
  } else {
    await reconcile(row)
  }
  await events.updateOne(
    { _id: id },
    {
      $setOnInsert: {
        external: row.external,
        type,
        timestamp,
        reference: data.id,
        status: data.status,
        order: data.order_id,
      },
    },
    { upsert: true },
  )

  return c.body(null, 204)
})

async function checkoutEvent(teamId: string, { type, data }: z.infer<typeof event>) {
  if (type === 'checkout.created' && data.metadata?.attempt) {
    await accounts().updateOne(
      { _id: teamId, creating: data.metadata.attempt },
      { $set: { checkout: data.id }, $unset: { creating: '' }, $inc: { revision: 1 } },
    )
  }
  if (data.status === 'expired' || data.status === 'failed')
    await accounts().updateOne(
      { _id: teamId, checkout: data.id },
      {
        $set: { failed: data.status === 'failed' },
        $unset: { checkout: '' },
        $inc: { revision: 1 },
      },
    )
}
