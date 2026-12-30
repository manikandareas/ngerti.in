import * as SecureStore from 'expo-secure-store'

import { rememberDevice } from '../system/push-store'

import { servers } from './servers'
import { apiFor } from './use-server'

import type { Server } from './servers'

const mockKv = new Map<string, string>()
const mockKeychain = new Map<string, string>()
const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>()

jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    mockKv.set(key, value)
  },
}))
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'this-device',
  setItemAsync: jest.fn((key: string, value: string) => {
    mockKeychain.set(key, value)

    return Promise.resolve()
  }),
  getItemAsync: (key: string) => Promise.resolve(mockKeychain.get(key) ?? null),
  deleteItemAsync: (key: string) => {
    mockKeychain.delete(key)

    return Promise.resolve()
  },
}))

const server = (id: string, userId = 'u1'): Server => ({
  id,
  origin: `https://${id}.example`,
  name: id,
  user: { id: userId, name: 'Vina' },
  teamId: 't1',
})

beforeEach(async () => {
  mockFetch.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
  for (const { id } of servers.list()) await servers.remove(id)
  mockFetch.mockClear()
})

test('keeps one session per server and remembers the active one', async () => {
  await servers.add(server('a'), 'nus_a')
  await servers.add(server('b'), 'nus_b')

  expect(servers.list().map((s) => s.id)).toEqual(['a', 'b'])
  expect(servers.active()?.id).toBe('b')
  servers.activate('a')
  expect(servers.active()?.id).toBe('a')
  servers.activate('nope')
  expect(servers.active()?.id).toBe('a')
  await expect(servers.token('b')).resolves.toBe('nus_b')
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('session.a', 'nus_a', {
    keychainAccessible: 'this-device',
  })
  expect([...mockKv.values()].join()).not.toContain('nus_')
})

test('the snapshot stays the same object until something changes', async () => {
  const listener = jest.fn()
  const unsubscribe = servers.subscribe(listener)

  await servers.add(server('a'), 'nus_a')
  expect(listener).toHaveBeenCalledTimes(1)
  expect(servers.active()).toBe(servers.active())
  expect(servers.list()).toBe(servers.list())
  unsubscribe()
  await servers.add(server('b'), 'nus_b')
  expect(listener).toHaveBeenCalledTimes(1)
})

test('remove signs out on the server and drops the token, even offline', async () => {
  const removed = jest.fn()
  const stop = servers.onRemove(removed)

  await servers.add(server('a'), 'nus_a')
  await servers.add(server('b'), 'nus_b')
  await servers.remove('b')

  const [url, init] = mockFetch.mock.calls[0]

  expect(url).toBe('https://b.example/auth/sessions/current')
  expect(init.method).toBe('DELETE')
  expect(new Headers(init.headers).get('Authorization')).toBe('Bearer nus_b')
  expect(servers.active()?.id).toBe('a')

  mockFetch.mockRejectedValue(new TypeError('Network request failed'))
  await servers.remove('a')

  expect(servers.list()).toEqual([])
  expect(servers.active()).toBeNull()
  expect(mockKeychain.size).toBe(0)
  expect(removed.mock.calls).toEqual([['b'], ['a']])
  stop()
})

test('removes the phone before ending the same session, even when the device call fails', async () => {
  await servers.add(server('phone'), 'nus_phone')
  await rememberDevice('phone', { token: 'fake:test-phone', platform: 'android' })
  expect([...mockKv.values()].join()).not.toContain('fake:test-phone')
  mockFetch.mockRejectedValueOnce(new Error('offline'))

  await servers.remove('phone')
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
    'https://phone.example/push/devices/fake%3Atest-phone?platform=android',
    'https://phone.example/auth/sessions/current',
  ])
  expect(mockFetch.mock.calls.every(([, init]) => init.method === 'DELETE')).toBe(true)
  expect(mockKeychain.size).toBe(0)
})

test('an ended session keeps the server and asks to sign in again', async () => {
  await servers.add(server('a'), 'nus_a')
  mockFetch.mockResolvedValue(new Response('{}', { status: 401 }))
  expect(servers.signedIn('a')).toBe(true)

  await expect(apiFor(servers.active()!).get('/x')).rejects.toMatchObject({ status: 401 })
  await Promise.resolve()

  expect(servers.signedIn('a')).toBe(false)
  expect(servers.list()).toHaveLength(1)
  expect(mockKeychain.size).toBe(0)

  await servers.add(server('a'), 'nus_2')
  expect(servers.signedIn('a')).toBe(true)
  expect(servers.signedIn('nope')).toBe(false)
})

test('a token missing from the keychain counts as signed out', async () => {
  await servers.add(server('a'), 'nus_a')
  mockKeychain.clear()

  await expect(servers.token('a')).resolves.toBeNull()
  expect(servers.signedIn('a')).toBe(false)
})

test('another account on the same server starts with nothing cached', async () => {
  const removed = jest.fn()
  const stop = servers.onRemove(removed)

  await servers.add(server('a'), 'nus_a')
  await servers.add(server('a'), 'nus_2')
  expect(removed).not.toHaveBeenCalled()
  await servers.add(server('a', 'u2'), 'nus_3')
  expect(removed).toHaveBeenCalledWith('a')
  expect(servers.list()).toHaveLength(1)
  stop()
})

test('each server has one api object', async () => {
  await servers.add(server('a'), 'nus_a')

  const first = apiFor(servers.active()!)

  expect(apiFor(servers.list()[0])).toBe(first)
  await servers.add(server('b'), 'nus_b')
  expect(apiFor(servers.active()!)).not.toBe(first)
})

test('pending clients and sockets cannot use a replacement login', async () => {
  const original = server('a')

  await servers.add(original, 'nus_a')
  const old = apiFor(original)

  await servers.add(server('a', 'u2'), 'nus_b')
  await expect(old.send('POST', '/x')).rejects.toMatchObject({ status: 401 })
  await expect(servers.token('a', original)).resolves.toBeNull()
  expect(mockFetch).not.toHaveBeenCalled()
  await expect(servers.token('a')).resolves.toBe('nus_b')
})

test('a slow logout cannot remove the next login', async () => {
  await servers.add(server('a'), 'nus_a')
  mockFetch.mockImplementationOnce(async () => {
    await servers.add(server('a'), 'nus_b')

    return new Response(null, { status: 204 })
  })
  await servers.remove('a')
  await expect(servers.token('a')).resolves.toBe('nus_b')
})

test('changing workspace invalidates the old client while keeping the signed-in account', async () => {
  await servers.add(server('a'), 'nus_a')
  const previous = servers.active()!
  const removed = jest.fn()
  const stop = servers.onRemove(removed)

  servers.switchTeam(previous, { id: 'next', name: 'B' })
  stop()
  expect(servers.active()?.teamId).toBe('next')
  expect(removed).toHaveBeenCalledWith('a')
  await expect(servers.token('a', previous)).resolves.toBeNull()
  await expect(servers.token('a')).resolves.toBe('nus_a')
})
