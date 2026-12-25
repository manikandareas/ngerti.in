import { createHash } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getNgertiinUserById } from '@/lib/identity/auth'
import { redisQuota } from '@/lib/identity/device-login-quota'
import { pairings } from '@/lib/identity/pairing'
import { issueSession } from '@/lib/identity/start-session'
import { clientIp, signInDevice, signInSource } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth'

import type { AuthVariables } from '@/middleware/auth'

export function createPairingRoutes(store = pairings, quota = redisQuota) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  // The code on screen is worth a session, so creating one needs a signed-in,
  // recently verified person (see STEP_UP), and redeeming asks no second factor again.
  routes.post('/', requireAuth, async (c) => {
    if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'Sign in to connect a phone.')
    const { id, secret, expiresAt } = await store.create(c.get('userId'))

    c.header('Cache-Control', 'no-store')

    // The app talks to the API, so the address in the code is the API's. The
    // secret sits after `#` to stay out of access logs and Referer headers.
    return c.json(
      { id, secret, url: `${config.auth.publicBaseUrl}/pair#${secret}`, expiresAt },
      201,
    )
  })

  routes.post(
    '/redeem',
    zv('json', z.strictObject({ secret: z.string().min(20).max(200) })),
    async (c) => {
      const ip = clientIp(c.req.header('CF-Connecting-IP'), c.req.header('X-Forwarded-For'))

      // No address, no honest key: one shared bucket would throttle everyone (see password.ts).
      if (ip) {
        const key = `pairing:ip:${createHash('sha256').update(ip).digest('hex').slice(0, 32)}`

        if (!(await quota(key, 20, 3600))) {
          throw new AppError(429, 'rate_limited', 'Too many sign-in requests; try again later')
        }
      }

      const device = signInDevice(signInSource((name) => c.req.header(name)))
      const userId = await store.redeem(c.req.valid('json').secret, device)
      const user = userId ? await getNgertiinUserById(userId) : null

      if (!user) {
        throw new AppError(
          410,
          'pairing_expired',
          'This code was used or is too old. Scan a new one.',
        )
      }
      c.header('Cache-Control', 'no-store')

      return c.json(await issueSession(c, user))
    },
  )

  routes.get('/:id', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store')

    return c.json(await store.status(c.get('userId'), c.req.param('id')))
  })

  return routes
}

export const pairingRoutes = createPairingRoutes()
