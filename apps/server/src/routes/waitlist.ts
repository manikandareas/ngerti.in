import { Hono } from 'hono'

import { waitlistRequestSchema } from '@/lib/api/waitlist'
import { clientIp } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { consumeWaitlistRateLimit, joinWaitlist } from '@/lib/waitlist'

import type { DownloadHandoffRateLimitResult } from '@/lib/download-handoff-rate-limit'
import type { WaitlistRequest } from '@/lib/waitlist'

type Dependencies = {
  consume(clientIp: string): Promise<DownloadHandoffRateLimitResult>
  join(request: WaitlistRequest): Promise<void>
}

// Public, unauthenticated: the marketing site's waitlist form. It grants no
// access, and never says whether an address had already joined.
export function createWaitlistRoutes(dependencies: Dependencies) {
  const routes = new Hono()

  routes.post('/', zv('json', waitlistRequestSchema), async (c) => {
    const ip =
      clientIp(c.req.header('CF-Connecting-IP'), c.req.header('X-Forwarded-For')) ?? 'unknown'
    const result = await dependencies.consume(ip)

    if (result === 'limited') return c.json({ error: 'rate_limited' }, 429)
    if (result === 'unavailable') return c.json({ error: 'limiter_unavailable' }, 503)
    await dependencies.join(c.req.valid('json'))

    return c.json({ ok: true })
  })

  return routes
}

export const waitlistRoutes = createWaitlistRoutes({
  consume: consumeWaitlistRateLimit,
  join: joinWaitlist,
})
