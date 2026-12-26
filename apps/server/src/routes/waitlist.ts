import { Hono } from 'hono'

import { config } from '@/config'
import { visitRequestSchema, waitlistRequestSchema } from '@/lib/api/waitlist'
import { isCloud } from '@/lib/instance/cloud'
import { clientIp } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { consumeWaitlistRateLimit, joinWaitlist, recordVisit } from '@/lib/waitlist'

import type { WaitlistRequest } from '@/lib/waitlist'
import type { MiddlewareHandler } from 'hono'

type Dependencies = {
  consume: typeof consumeWaitlistRateLimit
  visit(visitorId: string): Promise<void>
  join(request: WaitlistRequest): Promise<void>
}

// Public, unauthenticated: the marketing site's waitlist form. It grants no
// access, and never says whether an address had already joined.
export function createWaitlistRoutes(dependencies: Dependencies) {
  const routes = new Hono()

  const limit =
    (visit: boolean): MiddlewareHandler =>
    async (c, next) => {
      if (
        visit &&
        (!isCloud() || !config.auth.wwwOrigin || c.req.header('Origin') !== config.auth.wwwOrigin)
      )
        return c.notFound()
      const ip =
        clientIp(c.req.header('CF-Connecting-IP'), c.req.header('X-Forwarded-For')) ?? 'unknown'
      const result = await dependencies.consume(ip, visit)

      if (result === 'limited') return c.json({ error: 'rate_limited' }, 429)
      if (result === 'unavailable') return c.json({ error: 'limiter_unavailable' }, 503)
      await next()
    }

  routes.post('/visit', zv('json', visitRequestSchema), limit(true), async (c) => {
    await dependencies.visit(c.req.valid('json').visitorId)

    return c.json({ ok: true })
  })

  routes.post('/', zv('json', waitlistRequestSchema), limit(false), async (c) => {
    await dependencies.join(c.req.valid('json'))

    return c.json({ ok: true })
  })

  return routes
}

export const waitlistRoutes = createWaitlistRoutes({
  consume: consumeWaitlistRateLimit,
  visit: recordVisit,
  join: joinWaitlist,
})
