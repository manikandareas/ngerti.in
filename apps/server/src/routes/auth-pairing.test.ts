import { beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { createPairings, PAIRING_TTL_S } from '@/lib/identity/pairing'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requestLog } from '@/middleware/request-log'

import type * as dbActual from '@/lib/db'
import type * as identityActual from '@/lib/identity'
import type { Quota } from '@/lib/identity/device-login-quota'

// Run with: cd apps/server && bun --no-env-file --smol test --isolate src/routes/auth-pairing.test.ts

const USER = {
  id: '507f1f77bcf86cd799439011',
  email: 'bruce@example.com',
  name: 'Bruce',
  username: 'bruce',
  avatarURL: '',
  language: 'en-US',
  createdAt: new Date().toISOString(),
}
const OTHER = { ...USER, id: '507f1f77bcf86cd799439012' }
const SESSION = '507f1f77bcf86cd7994390aa'

let mfa: object | undefined
let liveUser: boolean
const sessions: Record<string, unknown>[] = []

useDb({
  db: (() => ({
    collection: (name: string) => ({
      findOne: async () =>
        name === 'user_sessions' ? { createdAt: new Date(0) } : mfa ? { mfa } : null,
      insertOne: async (doc: Record<string, unknown>) => sessions.push(doc),
      find: () => ({ limit: () => ({ toArray: async () => [] }) }),
    }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({
  authenticateToken: (async (token: string) =>
    ({
      owner: { user: USER, sessionId: SESSION },
      stranger: { user: OTHER, sessionId: SESSION },
      sessionless: { user: USER },
    })[token] ?? null) as unknown as typeof identityActual.authenticateToken,
  getNgertiinUserById: (async (id: string) =>
    liveUser && id === USER.id ? USER : null) as unknown as typeof identityActual.getNgertiinUserById,
})

const { createPairingRoutes } = await import('@/routes/auth-pairing')

let now: number
let values: Map<string, { value: string; expiresAt: number }>
let pairings: ReturnType<typeof createPairings>

const read = (key: string) => {
  const entry = values.get(key)

  return entry && entry.expiresAt > now ? entry.value : null
}

beforeEach(() => {
  now = 0
  mfa = undefined
  liveUser = true
  sessions.length = 0
  values = new Map()
  pairings = createPairings({
    set: async (key, value, ttl) => {
      values.set(key, { value, expiresAt: now + ttl })
    },
    get: async (key) => read(key),
    take: async (key) => {
      const value = read(key)

      values.delete(key)

      return value
    },
  })
})

function app(quota: Quota = async () => true) {
  const outer = new Hono()

  outer.use('*', requestLog())
  outer.onError(errorHandler)
  outer.route('/auth/pairings', createPairingRoutes(pairings, quota))

  return outer
}

const create = (token?: string, target = app()) =>
  target.request('/auth/pairings', {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })

const redeem = (body: unknown, target = app()) =>
  target.request('/auth/pairings/redeem', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-atlas-client': 'ngertiin-ios/1.0.0',
      'x-forwarded-for': '203.0.113.7',
    },
    body: JSON.stringify(body),
  })

const status = async (id: string, token: string) =>
  (
    await app().request(`/auth/pairings/${id}`, { headers: { authorization: `Bearer ${token}` } })
  ).json()

describe('the pairing store', () => {
  test('a secret signs one phone in, once', async () => {
    const pairing = await pairings.create('user-1')

    expect(await pairings.status('user-1', pairing.id)).toEqual({ status: 'waiting' })
    expect(await pairings.redeem(pairing.secret, 'iPhone 16')).toBe('user-1')
    expect(await pairings.redeem(pairing.secret, 'iPhone 16')).toBeNull()
    expect(await pairings.status('user-1', pairing.id)).toEqual({
      status: 'connected',
      device: 'iPhone 16',
    })
  })

  test('two phones at the same moment: one wins', async () => {
    const { secret } = await pairings.create('user-1')
    const results = await Promise.all([
      pairings.redeem(secret, 'iPhone'),
      pairings.redeem(secret, 'Pixel'),
    ])

    expect(results.filter(Boolean)).toEqual(['user-1'])
  })

  test('the secret expires, and the status says so', async () => {
    const pairing = await pairings.create('user-1')

    now = PAIRING_TTL_S

    expect(await pairings.redeem(pairing.secret, 'iPhone')).toBeNull()
    expect(await pairings.status('user-1', pairing.id)).toEqual({ status: 'expired' })
  })

  test('the secret itself is never stored', async () => {
    const { secret } = await pairings.create('user-1')

    expect(JSON.stringify([...values])).not.toContain(secret)
  })

  test('another account cannot watch a pairing, and a guessed secret does nothing', async () => {
    const pairing = await pairings.create('user-1')

    expect(await pairings.status('user-2', pairing.id)).toEqual({ status: 'expired' })
    expect(await pairings.redeem('wrong', 'iPhone')).toBeNull()
    expect(await pairings.status('user-1', pairing.id)).toEqual({ status: 'waiting' })
  })
})

describe('the pairing routes', () => {
  test('only a signed-in session creates a code', async () => {
    expect((await create()).status).toBe(401)
    expect((await create('sessionless')).status).toBe(403)
    expect(values.size).toBe(0)
  })

  test('two-factor accounts must have verified recently', async () => {
    mfa = {}
    const response = await create('owner')

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: { code: 'reauth_required' } })
    expect(values.size).toBe(0)
  })

  test('a code signs a phone in once, and only its creator watches it', async () => {
    const response = await create('owner')

    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const { id, secret, url } = (await response.json()) as Record<string, string>

    expect(url).toEndWith(`/pair#${secret}`)

    const redeemed = await redeem({ secret })

    expect(redeemed.status).toBe(200)
    expect(redeemed.headers.get('cache-control')).toBe('no-store')
    expect(await redeemed.json()).toEqual({ token: expect.stringMatching(/^nus_/), user: USER })
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ userId: USER.id, client: 'ngertiin-ios/1.0.0' })

    const again = await redeem({ secret })

    expect(again.status).toBe(410)
    expect(await again.json()).toMatchObject({ error: { code: 'pairing_expired' } })
    expect(await status(id!, 'owner')).toEqual({ status: 'connected', device: 'Ngertiin for iOS' })
    expect(await status(id!, 'stranger')).toEqual({ status: 'expired' })
  })

  test('a deleted account gets no session', async () => {
    const { secret } = (await (await create('owner')).json()) as { secret: string }

    liveUser = false

    expect((await redeem({ secret })).status).toBe(410)
    expect(sessions).toEqual([])
  })

  test('redeeming is rate limited per address, before the secret is spent', async () => {
    const { secret } = (await (await create('owner')).json()) as { secret: string }
    const keys: string[] = []
    const limited = app(async (key) => {
      keys.push(key)

      return false
    })

    expect((await redeem({ secret }, limited)).status).toBe(429)
    expect(keys[0]).toStartWith('pairing:ip:')
    expect(keys[0]).not.toContain('203.0.113.7')
    expect((await redeem({ secret })).status).toBe(200)
  })

  test('the secret is in no log line and no error', async () => {
    const lines: unknown[] = []
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args)
      }),
    )
    const { secret } = (await (await create('owner')).json()) as { secret: string }
    const errors = [
      await redeem({ secret, extra: true }),
      await redeem({ secret: secret.repeat(10) }),
    ]

    await redeem({ secret })
    errors.push(await redeem({ secret }))

    for (const spy of spies) spy.mockRestore()
    expect(errors.map((r) => r.status)).toEqual([400, 400, 410])
    for (const response of errors) expect(await response.text()).not.toContain(secret)
    expect(lines.length).toBeGreaterThan(0)
    expect(JSON.stringify(lines)).not.toContain(secret)
  })
})
