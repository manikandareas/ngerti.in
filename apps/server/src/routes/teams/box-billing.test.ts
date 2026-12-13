import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { workspaceClient } from '../workspace-client'

import { boxBillingRoutes } from './box-billing'

import type { TeamAuthVariables } from '@/middleware/auth'

const teamId = '0123456789abcdef01234567'
const path = `/_workspace/teams/${teamId}/box-billing`
const billing = 'https://billing.example.test/service'
const portal = 'https://stripe.example.test/portal'

function fixture(provider: () => string | undefined, ...responses: Response[]) {
  const calls: unknown[] = []
  const backend = new Hono<{ Variables: TeamAuthVariables }>()

  backend.onError(errorHandler)
  backend.use('*', async (c, next) => {
    const token = c.req.header('authorization')?.slice('Bearer '.length)

    if (!token) return c.body(null, 401)
    c.set('authToken', token)
    c.set('teamId', teamId)
    c.set('teamRole', token === 'admin-fixture' ? 'ADMINISTRATOR' : 'EDITOR')
    await next()
  })
  backend.route(
    `/teams/${teamId}/box-billing`,
    boxBillingRoutes(provider, (async (url, init) => {
      expect(init?.redirect).toBe('error')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer admin-fixture')
      calls.push([
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
        init?.method,
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ])
      const response = responses.shift()

      if (!response) throw new Error('Unexpected billing request')

      return response
    }) as typeof fetch),
  )
  const workspace = new Hono().route(
    '/_workspace',
    workspaceClient((req) => backend.fetch(req)),
  )

  return {
    calls,
    request: (endpoint: 'page' | 'subscription', token?: string, body?: unknown) =>
      workspace.request(`${path}/${endpoint}`, {
        method: endpoint === 'page' ? 'POST' : 'GET',
        headers: {
          'x-ngertiin-client': 'workspace',
          'content-type': 'application/json',
          ...(token ? { cookie: `ngertiin_session=${token}` } : {}),
        },
        body: JSON.stringify(body),
      }),
  }
}

test('only the Team admin can request checkout, the existing portal and subscription', async () => {
  const f = fixture(
    () => billing,
    Response.json({ error: 'already_subscribed' }, { status: 409 }),
    Response.json({ url: portal, extra: 'private provider metadata' }),
    Response.json({ plan: null, invoices: [] }),
  )

  expect((await f.request('page', 'editor-fixture', { vcpus: 4 })).status).toBe(403)
  expect((await f.request('subscription')).status).toBe(401)
  expect(f.calls).toEqual([])
  const page = await f.request('page', 'admin-fixture', { vcpus: 4 })

  expect(page.headers.get('cache-control')).toBe('no-store')
  expect(await page.json()).toEqual({ url: portal })
  expect(await (await f.request('subscription', 'admin-fixture')).json()).toEqual({
    plan: null,
    invoices: [],
  })
  expect(f.calls).toEqual([
    [`${billing}/teams/${teamId}/checkout`, 'POST', { plan: 'ngertiin_box_4vcpu_monthly' }],
    [`${billing}/teams/${teamId}/portal`, 'POST', undefined],
    [`${billing}/teams/${teamId}/subscription`, 'GET', undefined],
  ])
})

test('the backend rejects injected service addresses, invalid links and large responses', async () => {
  const f = fixture(
    () => billing,
    Response.json({ url: ['javascript', 'alert(1)'].join(':') }),
    new Response('fixture', { headers: { 'content-length': String(1024 * 1024) } }),
  )

  expect(
    (await f.request('page', 'admin-fixture', { url: 'https://other.example.test' })).status,
  ).toBe(400)
  expect(f.calls).toEqual([])
  const invalidLink = await f.request('page', 'admin-fixture', {})

  expect(invalidLink.status).toBe(503)
  expect(await invalidLink.json()).toMatchObject({ error: { code: 'billing_unavailable' } })
  expect((await f.request('subscription', 'admin-fixture')).status).toBe(503)

  const insecure = fixture(() => 'http://billing.example.test')

  expect((await insecure.request('page', 'admin-fixture', {})).status).toBe(503)
  expect(insecure.calls).toEqual([])
})
