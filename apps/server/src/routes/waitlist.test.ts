import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { createWaitlistRoutes } from '@/routes/waitlist'

import type { DownloadHandoffRateLimitResult } from '@/lib/download-handoff-rate-limit'
import type { WaitlistRequest } from '@/lib/waitlist'

function setup(limit: DownloadHandoffRateLimitResult = 'allowed') {
  const joined: WaitlistRequest[] = []
  const clients: string[] = []
  const app = new Hono()

  app.onError(errorHandler)
  app.route(
    '/waitlist',
    createWaitlistRoutes({
      consume: (ip) => {
        clients.push(ip)

        return Promise.resolve(limit)
      },
      join: (request) => {
        joined.push(request)

        return Promise.resolve()
      },
    }),
  )

  const post = (body: unknown) =>
    app.request('/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
      body: JSON.stringify(body),
    })

  return { post, joined, clients }
}

describe('waitlist route', () => {
  test('normalizes the address before saving it', async () => {
    const { post, joined, clients } = setup()
    const response = await post({ email: '  Ana@Example.com ', useCase: ' Research ' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(joined).toEqual([{ email: 'ana@example.com', useCase: 'Research' }])
    expect(clients).toEqual(['203.0.113.7'])
  })

  test('rejects invalid input without consuming quota', async () => {
    const { post, joined, clients } = setup()

    expect((await post({ email: 'ana@example' })).status).toBe(400)
    expect((await post({ email: { $ne: null } })).status).toBe(400)
    expect((await post({ email: 'ana@example.com', useCase: 'x'.repeat(501) })).status).toBe(400)
    expect(joined).toEqual([])
    expect(clients).toEqual([])
  })

  test('saves nothing when the quota is exhausted or unavailable', async () => {
    const limited = setup('limited')
    const unavailable = setup('unavailable')

    expect((await limited.post({ email: 'ana@example.com' })).status).toBe(429)
    expect((await unavailable.post({ email: 'ana@example.com' })).status).toBe(503)
    expect([...limited.joined, ...unavailable.joined]).toEqual([])
  })
})
