import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import {
  createComputerSubscriptionRoutes,
  createLiveActivityRoutes,
  createPushDeviceRoutes,
} from '@/routes/push-devices'

import type { PushDeviceRegistration, PushDeviceStore } from '@/lib/push/devices'
import type { LiveActivityRow, LiveActivityToken } from '@/lib/push/live-activities'
import type { AuthVariables } from '@/middleware/auth'

const TOKEN = 'AB'.repeat(32)
let registered: { userId: string; device: PushDeviceRegistration }[]
let unregistered: { userId: string; token: string }[]
let activities: { sessionId: string; token: LiveActivityToken; row: LiveActivityRow }[]

const store: PushDeviceStore = {
  register: async (userId, device, sessionId) => {
    expect(sessionId).toBe('signed-in')
    registered.push({ userId, device })
  },
  unregister: async (userId, token, sessionId) => {
    expect(sessionId).toBe('signed-in')
    unregistered.push({ userId, token })
  },
  listForUser: async () => [],
  removeToken: async () => {},
}

const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', 'user-1')
  c.set('sessionId', 'signed-in')
  await next()
})
app.route('/push', createPushDeviceRoutes(store))
app.route(
  '/push',
  createLiveActivityRoutes(
    async (sessionId, token, row) => {
      activities.push({ sessionId, token, row })
    },
    async (userId, teamId, sessionId) => {
      if (userId !== 'user-1' || teamId !== 'team-1') return null
      if (sessionId === 'readable') return { title: 'Fix login' }

      return sessionId === 'untitled' ? {} : null
    },
    {
      listForUser: async (userId) =>
        ['signed-in', 'other'].map((authSessionId) => ({
          userId,
          authSessionId,
          deviceId: authSessionId + '-phone',
          token: TOKEN,
          platform: 'ios' as const,
          environment: 'production' as const,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
    },
  ),
)
app.onError(errorHandler)

function put(body: unknown) {
  return app.request('/push/devices', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  registered = []
  unregistered = []
  activities = []
})

describe('push device routes', () => {
  test('registers the device for the signed-in user with a normalized token', async () => {
    const response = await put({
      token: TOKEN,
      deviceId: 'vendor-id',
      environment: 'sandbox',
      bundleId: 'ai.ngertiin.ios',
      platform: 'ios',
    })

    expect(response.status).toBe(200)
    expect(registered).toEqual([
      {
        userId: 'user-1',
        device: {
          token: TOKEN.toLowerCase(),
          deviceId: 'vendor-id',
          environment: 'sandbox',
          bundleId: 'ai.ngertiin.ios',
          platform: 'ios',
        },
      },
    ])
  })

  test('an iOS device opts in explicitly without naming the account or sign-in', async () => {
    const registration = { token: TOKEN, deviceId: 'd', environment: 'sandbox' }
    expect((await put({ ...registration, lockScreenAnswers: 'true' })).status).toBe(400)
    expect(
      (
        await put({
          ...registration,
          lockScreenAnswers: true,
          authSessionId: 'other',
          userId: 'other',
        })
      ).status,
    ).toBe(200)
    expect(registered[0]?.device.lockScreenAnswers).toBe(true)
    expect(registered[0]?.device).not.toHaveProperty('authSessionId')
    expect(registered[0]?.userId).toBe('user-1')
  })

  test('a credential without a sign-in cannot change phone registrations', async () => {
    const noSession = new Hono<{ Variables: AuthVariables }>()
    noSession.use('*', async (c, next) => {
      c.set('userId', 'user-1')
      await next()
    })
    noSession.route('/push', createPushDeviceRoutes(store))
    noSession.onError(errorHandler)
    const response = await noSession.request('/push/devices', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: TOKEN, deviceId: 'd', environment: 'sandbox' }),
    })
    expect(response.status).toBe(403)
    expect((await noSession.request('/push/devices/' + TOKEN, { method: 'DELETE' })).status).toBe(
      403,
    )
    expect(registered).toHaveLength(0)
    expect(unregistered).toHaveLength(0)
  })

  test('rejects a malformed token or environment', async () => {
    expect((await put({ token: 'nope', deviceId: 'd', environment: 'sandbox' })).status).toBe(400)
    expect((await put({ token: TOKEN, deviceId: 'd', environment: 'staging' })).status).toBe(400)
    expect(registered).toEqual([])
  })

  test('unregisters only for the signed-in user', async () => {
    const response = await app.request(`/push/devices/${TOKEN}`, { method: 'DELETE' })

    expect(response.status).toBe(200)
    expect(unregistered).toEqual([{ userId: 'user-1', token: TOKEN.toLowerCase() }])
  })
})

describe('Android FCM device registration', () => {
  const token = 'AbC:Mixed_Case-token.123'

  test('preserves the opaque FCM token and project binding', async () => {
    const response = await put({
      token,
      deviceId: 'android-1',
      platform: 'android',
      environment: 'production',
      bundleId: 'ai.ngertiin.android',
      projectId: 'ngertiin-android',
      lockScreenAnswers: false,
    })

    expect(response.status).toBe(200)
    expect(registered[0]?.device.token).toBe(token)
    expect(registered[0]?.device.lockScreenAnswers).toBe(false)
    expect(registered[0]?.device.projectId).toBe('ngertiin-android')
  })
  test('unregisters Android tokens without changing their case', async () => {
    const response = await app.request(
      `/push/devices/${encodeURIComponent(token)}?platform=android`,
      { method: 'DELETE' },
    )

    expect(response.status).toBe(200)
    expect(unregistered[0]?.token).toBe(token)
  })
  test('rejects incomplete or invalid Android registration', async () => {
    expect((await put({ token, deviceId: 'd', platform: 'android' })).status).toBe(400)
    expect(
      (
        await put({
          token: 'bad token',
          deviceId: 'd',
          platform: 'android',
          environment: 'production',
          bundleId: 'ai.ngertiin.android',
          projectId: 'ngertiin-android',
        })
      ).status,
    ).toBe(400)
  })
})

describe('Live Activity registration', () => {
  function putActivity(body: Record<string, unknown>) {
    return app.request('/push/live-activities', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: TOKEN,
        teamId: 'team-1',
        deviceId: 'signed-in-phone',
        environment: 'production',
        ...body,
      }),
    })
  }

  test("stores the token with the conversation's own title, not the client's", async () => {
    expect((await putActivity({ sessionId: 'readable', title: 'Spoofed' })).status).toBe(200)
    expect(activities).toEqual([
      {
        sessionId: 'readable',
        token: {
          token: TOKEN.toLowerCase(),
          userId: 'user-1',
          deviceId: 'signed-in-phone',
          authSessionId: 'signed-in',
          environment: 'production',
        },
        row: { teamId: 'team-1', title: 'Fix login' },
      },
    ])
  })

  test('requires the phone registered by this sign-in in this APNs environment', async () => {
    const row = { sessionId: 'readable' }
    expect((await putActivity({ ...row, deviceId: undefined })).status).toBe(400)
    expect((await putActivity({ ...row, deviceId: 'other-phone' })).status).toBe(403)
    expect((await putActivity({ ...row, environment: 'sandbox' })).status).toBe(403)
    expect(activities).toEqual([])
  })

  test('a readable conversation without a title still gets a row', async () => {
    expect((await putActivity({ sessionId: 'untitled' })).status).toBe(200)
    expect(activities.map((a) => a.row)).toEqual([{ teamId: 'team-1', title: '' }])
  })

  test('refuses a conversation the user cannot read', async () => {
    expect((await putActivity({ sessionId: 'someone-elses' })).status).toBe(404)
    expect((await putActivity({ sessionId: 'readable', teamId: 'team-2' })).status).toBe(404)
    expect(activities).toEqual([])
  })
})

describe('personal computer subscriptions', () => {
  test('defaults empty and subscribes and unsubscribes only as the authenticated person', async () => {
    const selected = new Map<string, Set<string>>()
    const routes = createComputerSubscriptionRoutes({
      list: async (userId) => [...(selected.get(userId) ?? [])],
      set: async (userId, deviceId, enabled) => {
        const ids = selected.get(userId) ?? new Set<string>()

        if (enabled) ids.add(deviceId)
        else ids.delete(deviceId)
        selected.set(userId, ids)
      },
    })
    const app = new Hono<{ Variables: AuthVariables }>()

    app.use('*', async (c, next) => {
      c.set('userId', 'user-1')
      await next()
    })
    app.route('/subscriptions-test', routes)
    const read = () => app.request('/subscriptions-test/computer-subscriptions')

    expect(await (await read()).json()).toEqual({ deviceIds: [] })
    const write = (enabled: boolean) =>
      app.request('/subscriptions-test/computer-subscriptions/mac-1', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled, userId: 'another-person' }),
      })

    expect((await write(true)).status).toBe(200)
    expect(await (await read()).json()).toEqual({ deviceIds: ['mac-1'] })
    expect(selected.has('another-person')).toBe(false)
    expect((await write(false)).status).toBe(200)
    expect(await (await read()).json()).toEqual({ deviceIds: [] })
  })
})
