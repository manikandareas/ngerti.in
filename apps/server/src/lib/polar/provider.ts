import { z } from 'zod'

import { polarSandbox } from '@/config/polar'

export const personal = '5e819375-a9d3-4d39-9d0b-24d3192149a2'
export const price = 149_000 * 100
const failed = () => new Error('Could not verify Polar sandbox billing')

async function polar<T>(path: string, schema: z.ZodType<T>, body?: object): Promise<T> {
  const token = polarSandbox.token

  if (!polarSandbox.enabled || !token) throw failed()
  const response = await fetch(`https://sandbox-api.polar.sh/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  }).catch(() => null)

  if (!response?.ok) throw failed()
  const result = schema.safeParse(await response.json().catch(() => null))

  if (!result.success) throw failed()

  return result.data
}

const destination = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value)

    return url.origin === 'https://sandbox.polar.sh' && !url.username && !url.password
  })
const checkout = z.object({
  metadata: z.object({ attempt: z.string().optional() }).optional(),
  id: z.string().uuid(),
  status: z.string(),
  expires_at: z.string().datetime({ offset: true }),
  external_customer_id: z.string().nullable(),
  product_id: z.literal(personal),
  product: z.object({
    id: z.literal(personal),
    visibility: z.literal('private'),
    is_archived: z.literal(false),
    recurring_interval: z.literal('month'),
    recurring_interval_count: z.literal(1),
    trial_interval: z.null(),
  }),
  currency: z.literal('idr'),
  amount: z.literal(price),
  allow_trial: z.literal(false),
  url: destination,
})

export function createCheckout(customer?: string, attempt?: string) {
  return polar('checkouts/', checkout, {
    products: [personal],
    currency: 'idr',
    allow_trial: false,
    allow_discount_codes: false,
    external_customer_id: customer,
    metadata: attempt ? { attempt } : undefined,
  })
}

export const readCheckout = (id: string) => polar(`checkouts/${id}`, checkout)

export async function recoverCheckout(external: string, attempt: string) {
  const query = new URLSearchParams({ external_customer_id: external, product_id: personal })
  const result = await polar(
    `checkouts/?${query.toString()}`,
    z.object({ items: z.array(checkout) }),
  )

  return result.items.find(
    (item) => item.external_customer_id === external && item.metadata?.attempt === attempt,
  )
}

export async function portal(customer: string) {
  const result = await polar(
    'customer-sessions/',
    z.object({
      customer_portal_url: destination,
      customer_id: z.literal(customer),
    }),
    { customer_id: customer },
  )

  return { url: result.customer_portal_url }
}

const entity = z.object({
  id: z.string().uuid(),
  created_at: z.string(),
  modified_at: z.string().nullable(),
  customer_id: z.string().uuid(),
  customer: z.object({ external_id: z.string() }),
  product_id: z.literal(personal),
  currency: z.literal('idr'),
  status: z.string(),
})

export const subscription = entity.extend({
  checkout_id: z.string().uuid().nullable(),
  amount: z.literal(price),
  recurring_interval: z.literal('month'),
  recurring_interval_count: z.literal(1),
  current_period_start: z.string(),
  current_period_end: z.string().nullable(),
  cancel_at_period_end: z.boolean(),
  ends_at: z.string().nullable(),
})
export const order = entity.extend({
  paid: z.boolean(),
  checkout_id: z.string().uuid().nullable(),
  net_amount: z.number().int(),
  platform_fee_amount: z.number().int(),
  platform_fee_currency: z.string().nullable(),
  billing_reason: z.string(),
  items: z.array(
    z.object({
      proration: z.boolean(),
      amount: z.number().int(),
      start_timestamp: z.string().datetime({ offset: true }).nullable(),
      end_timestamp: z.string().datetime({ offset: true }).nullable(),
    }),
  ),
  subscription_id: z.string().uuid().nullable(),
  total_amount: z.number().int(),
  tax_amount: z.number().int(),
  refunded_amount: z.number().int(),
  refunded_tax_amount: z.number().int(),
  receipt_number: z.string().nullable().optional(),
  next_payment_attempt_at: z.string().nullable(),
})

export async function listBilling<T extends z.infer<typeof entity>>(
  resource: 'subscriptions' | 'orders',
  schema: z.ZodType<T>,
  external: string,
) {
  const query = new URLSearchParams({
    external_customer_id: external,
    product_id: personal,
    limit: '100',
  })
  const items: T[] = []

  for (let page = 1; ; page++) {
    const result = await polar(
      `${resource}/?${query.toString()}&page=${String(page)}`,
      z.object({
        items: z.array(schema),
        pagination: z.object({ max_page: z.number().int() }),
      }),
    )

    for (const item of result.items) {
      if (item.customer.external_id !== external) throw failed()
      items.push(item)
    }
    if (page >= result.pagination.max_page) return items
  }
}
