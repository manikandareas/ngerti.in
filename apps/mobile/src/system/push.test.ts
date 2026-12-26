import * as Notifications from 'expo-notifications'

import { setOrigins } from '../../modules/decision-actions'

import { allowed, disablePush, registerPush, syncOrigins } from './push'
import { preference } from './push-store'

import type { Server } from '../api/servers'

const mockServer: Server = {
  id: 'phone',
  origin: 'https://my.example',
  name: 'Office',
  teamId: 'team',
  user: { id: 'me', name: 'Ada' },
}
const mockGet = jest.fn()
const mockRaw = jest.fn()
const mockPut = jest.fn()
const mockKv = new Map<string, string>()
const mockSafe = new Map<string, string>()
const mockSigned = jest.fn(() => true)

jest.mock('expo-notifications', () => ({
  getDevicePushTokenAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
}))
jest.mock('expo-application', () => ({
  applicationId: 'ai.ngertiin.ios',
  getIosPushNotificationServiceEnvironmentAsync: () => Promise.resolve('development'),
}))
jest.mock('expo-crypto', () => ({ randomUUID: () => 'installation' }))
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => mockKv.set(key, value),
}))
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSafe.get(key),
  setItemAsync: async (key: string, value: string) => mockSafe.set(key, value),
  deleteItemAsync: async (key: string) => mockSafe.delete(key),
}))
jest.mock('../../modules/decision-actions', () => ({ setOrigins: jest.fn() }))
jest.mock('../api/use-server', () => ({
  apiFor: () => ({ get: mockGet, send: mockPut, raw: mockRaw }),
}))
jest.mock('../api/servers', () => ({
  servers: {
    list: () => [mockServer],
    signedIn: () => mockSigned(),
    subscribe: () => () => undefined,
  },
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockSafe.clear()
  mockKv.clear()
  mockGet.mockResolvedValue({ features: { push: { ios: true, android: false } } })
  mockRaw.mockResolvedValue(new Response(null, { status: 204 }))
  mockPut.mockResolvedValue({ ok: true })
  mockSigned.mockReturnValue(true)
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never)
  jest
    .mocked(Notifications.getDevicePushTokenAsync)
    .mockResolvedValue({ type: 'ios', data: 'raw-token' })
})

test('no system prompt on an unsupported server or a background refresh', async () => {
  mockGet.mockResolvedValueOnce({ features: {} })
  expect(await registerPush(mockServer)).toBe('unsupported')
  mockGet.mockResolvedValueOnce({ features: { push: { ios: false } } })
  expect(await registerPush(mockServer)).toBe('unsupported')
  expect(await registerPush(mockServer, { refresh: true })).toBe('unsupported')
  expect(Notifications.getPermissionsAsync).not.toHaveBeenCalled()
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled()
  expect(mockPut).not.toHaveBeenCalled()
})

test('a registered phone uses raw tokens, throttles refresh and enables answers only by choice', async () => {
  const stop = syncOrigins()

  expect(await registerPush(mockServer)).toBe('on')
  expect(mockPut).toHaveBeenCalledWith(
    'PUT',
    '/push/devices',
    expect.objectContaining({
      platform: 'ios',
      token: 'raw-token',
      deviceId: 'installation',
      environment: 'sandbox',
      lockScreenAnswers: false,
    }),
  )
  expect([...mockKv.values()].join()).not.toContain('raw-token')
  expect(allowed()).toEqual([])
  await registerPush(mockServer, { refresh: true })
  expect(mockPut).toHaveBeenCalledTimes(1)
  await registerPush(mockServer, { answers: true })
  expect(setOrigins).toHaveBeenLastCalledWith([
    { server: mockServer.origin, accountId: 'me', teamId: 'team' },
  ])
  await registerPush(mockServer, { refresh: true, token: 'rotated', force: true })
  expect(mockPut).toHaveBeenLastCalledWith(
    'PUT',
    '/push/devices',
    expect.objectContaining({ token: 'rotated', lockScreenAnswers: true }),
  )
  await disablePush(mockServer)
  expect(mockRaw).toHaveBeenCalledWith(
    '/push/devices/rotated?platform=ios',
    expect.objectContaining({ method: 'DELETE' }),
  )
  expect(mockSafe.size).toBe(0)
  expect(setOrigins).toHaveBeenLastCalledWith([])
  stop()
})

test('offline opt-out blocks local answers at once and keeps removal pending for recovery', async () => {
  await registerPush(mockServer, { answers: true })
  mockRaw.mockRejectedValueOnce(new TypeError('offline'))
  await expect(disablePush(mockServer)).rejects.toThrow('offline')
  expect(allowed()).toEqual([])
  expect(preference('phone').pendingRemoval).toBe(true)
  await disablePush(mockServer)
  expect(preference('phone').pendingRemoval).toBeUndefined()
})

test('a response after sign-out cannot enable a permission for a later login', async () => {
  mockPut.mockImplementationOnce(async () => {
    mockSigned.mockReturnValue(false)
  })
  expect(await registerPush(mockServer, { answers: true })).toBe('unsupported')
  expect(preference('phone').enabled).toBe(false)
  expect(allowed()).toEqual([])
})
