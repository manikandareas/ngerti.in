import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { readBoundedBody } from '@/lib/agent/inbound-files'
import { rejectLegacyInCloud } from '@/lib/instance/cloud'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamAuthVariables } from '@/middleware/auth'

const httpsUrl = z.string().refine((value) => {
  const url = URL.parse(value)

  return url?.protocol === 'https:' && !url.username && !url.password
})
const pageInput = z.object({ vcpus: z.number().int().min(1).max(10_000).optional() }).strict()
const pageOutput = z.object({ url: httpsUrl })
const subscription = z.object({
  plan: z
    .object({
      vcpus: z.number(),
      status: z.string(),
      currentPeriodEnd: z.string().nullable(),
      cancelAt: z.string().nullable(),
      card: z.object({ brand: z.string(), last4: z.string() }).nullable(),
    })
    .nullable(),
  invoices: z.array(
    z.object({
      number: z.string().nullable(),
      total: z.number(),
      currency: z.string(),
      status: z.string().nullable(),
      created: z.string().nullable(),
      url: httpsUrl.nullable(),
    }),
  ),
})
const providerFailure = z.object({ error: z.string() })

export function boxBillingRoutes(
  billingUrl = () => config.box.billingUrl,
  fetchBilling: typeof fetch = fetch,
) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  routes.use('*', requireTeamRole('ADMINISTRATOR'))

  // The renderer uses its same-origin cookie. Only the configured billing service receives the bearer.
  async function exchange(
    teamId: string,
    token: string,
    operation: 'checkout' | 'portal' | 'subscription',
    vcpus?: number,
  ): Promise<unknown> {
    rejectLegacyInCloud()
    const configured = httpsUrl.safeParse(billingUrl())

    if (!configured.success)
      throw new AppError(503, 'billing_unavailable', 'This deployment has no billing service')
    const target = new URL(configured.data)

    target.pathname = `${target.pathname.replace(/\/$/u, '')}/teams/${encodeURIComponent(teamId)}/${operation}`
    target.search = ''
    target.hash = ''
    const unavailable = () => new AppError(502, 'billing_unavailable', 'Billing could not answer')
    const response = await fetchBilling(target, {
      method: operation === 'subscription' ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body:
        vcpus === undefined
          ? undefined
          : JSON.stringify({ plan: `ngertiin_box_${vcpus}vcpu_monthly` }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw unavailable()
    })
    const bytes = await readBoundedBody(response, 256 * 1024)

    if (!bytes) {
      await response.body?.cancel().catch(() => {})
      throw unavailable()
    }

    let value: unknown

    try {
      value = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      throw unavailable()
    }
    if (response.ok) return value

    const error = providerFailure.safeParse(value)

    switch (error.data?.error) {
      case 'already_subscribed':
        throw new AppError(409, 'already_subscribed', 'This team already has a plan')
      case 'checkout_in_progress':
        throw new AppError(
          409,
          'checkout_in_progress',
          'A checkout for this team is already in progress',
        )
      case 'forbidden':
        throw new AppError(403, 'forbidden', 'Only team administrators can manage billing')
      case 'no_customer':
        throw new AppError(409, 'no_customer', 'Choose a plan first')
      case undefined:
      default:
        throw unavailable()
    }
  }

  routes.get('/subscription', async (c) => {
    const value = await exchange(c.get('teamId'), c.get('authToken'), 'subscription')
    const result = subscription.safeParse(value)

    if (!result.success)
      throw new AppError(502, 'billing_unavailable', 'Billing returned an invalid subscription')
    c.header('cache-control', 'no-store')

    return c.json(result.data)
  })

  routes.post('/page', zv('json', pageInput), async (c) => {
    const { vcpus } = c.req.valid('json')
    const teamId = c.get('teamId')
    const token = c.get('authToken')
    const value =
      vcpus === undefined
        ? await exchange(teamId, token, 'portal')
        : await exchange(teamId, token, 'checkout', vcpus).catch((error: unknown) => {
            if (!(error instanceof AppError) || error.code !== 'already_subscribed') throw error

            return exchange(teamId, token, 'portal')
          })
    const result = pageOutput.safeParse(value)

    if (!result.success)
      throw new AppError(502, 'billing_unavailable', 'Billing returned an invalid link')
    c.header('cache-control', 'no-store')

    return c.json(result.data)
  })

  return routes
}
