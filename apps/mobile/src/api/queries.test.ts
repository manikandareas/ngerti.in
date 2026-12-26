import { persistQueryClientSave } from '@tanstack/react-query-persist-client'

import { ApiError } from './client'
import { keys, persistOptions, queryClient } from './queries'
import { servers } from './servers'

const CACHE = 'query-cache'
const mockKv = new Map<string, string>()

jest.mock('expo/fetch', () => ({
  fetch: () => Promise.resolve(new Response(null, { status: 204 })),
}))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-network', () => ({
  addNetworkStateListener: () => ({ remove: () => undefined }),
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true }),
}))
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    mockKv.set(key, value)
  },
  getItem: (key: string) => Promise.resolve(mockKv.get(key) ?? null),
  setItem: (key: string, value: string) => {
    mockKv.set(key, value)

    return Promise.resolve()
  },
  removeItemSync: (key: string) => mockKv.delete(key),
  removeItem: (key: string) => {
    mockKv.delete(key)

    return Promise.resolve()
  },
}))
jest.mock('expo-secure-store', () => ({
  setItemAsync: () => Promise.resolve(),
  getItemAsync: () => Promise.resolve(null),
  deleteItemAsync: () => Promise.resolve(),
}))

beforeAll(() => {
  jest.useFakeTimers()
})
afterEach(() => queryClient.clear())

test('every key starts with its server', () => {
  const all = [
    keys.conversations('s', 't'),
    keys.conversation('s', 'c'),
    keys.messages('s', 'c'),
    keys.permissions('s', 'c'),
    keys.decisions('s', 't'),
    keys.signIns('s', 't'),
    keys.devices('s', 't'),
    keys.routines('s', 't'),
    keys.goals('s', 't'),
    keys.boards('s', 't'),
    keys.board('s', 'b'),
    keys.projects('s', 't'),
    keys.account('s'),
    keys.teams('s'),
  ]

  expect(all.map((key) => key[0])).toEqual(all.map(() => 's'))
  expect(new Set(all.map((key) => JSON.stringify(key))).size).toBe(all.length)
})

test('a secret query is never written to disk', async () => {
  queryClient.setQueryData(keys.teams('s'), ['shown'])
  await queryClient.query({
    queryKey: keys.permissions('s', 'c'),
    queryFn: () => 'rm -rf private',
    meta: { secret: true },
  })
  await persistQueryClientSave({ queryClient, ...persistOptions })

  await jest.advanceTimersByTimeAsync(2000)

  const disk = mockKv.get(CACHE)

  expect(disk).toContain('shown')
  expect(disk).not.toContain('private')
  expect(disk).not.toContain('permissions')
})

test('a refused request is not repeated; other failures are, twice', () => {
  const retry = queryClient.getDefaultOptions().queries?.retry as (n: number, e: Error) => boolean

  expect(retry(0, new ApiError(403, 'forbidden', 'm'))).toBe(false)
  expect(retry(0, new ApiError(503, 'unavailable', 'm'))).toBe(true)
  expect(retry(1, new TypeError('offline'))).toBe(true)
  expect(retry(2, new TypeError('offline'))).toBe(false)
})

test('removing a server forgets what it showed', async () => {
  const add = (id: string) =>
    servers.add(
      { id, origin: 'https://a', name: id, user: { id: 'u', name: 'u' }, teamId: 't' },
      'nus_1',
    )

  await add('a')
  await add('b')
  queryClient.setQueryData(keys.teams('a'), 'forgotten')
  queryClient.setQueryData(keys.teams('b'), 2)
  void persistQueryClientSave({ queryClient, ...persistOptions })
  await jest.advanceTimersByTimeAsync(2000)
  expect(mockKv.get(CACHE)).toContain('forgotten')

  // Queue another snapshot while a write is throttled, then leave the server.
  void persistQueryClientSave({ queryClient, ...persistOptions })
  await jest.advanceTimersByTimeAsync(1)
  queryClient.setQueryData(keys.messages('a', 'chat'), 'forgotten during throttle')
  void persistQueryClientSave({ queryClient, ...persistOptions })
  await servers.remove('a')

  expect(mockKv.get(CACHE)).not.toContain('forgotten')
  await jest.advanceTimersByTimeAsync(3000)
  expect(mockKv.get(CACHE)).not.toContain('forgotten')
  expect(mockKv.get(CACHE)).toContain('["b","teams"]')

  expect(queryClient.getQueryData(keys.teams('a'))).toBeUndefined()
  expect(queryClient.getQueryData(keys.teams('b'))).toBe(2)
})

test('revocation removes only the expired session from memory and disk', async () => {
  for (const id of ['a', 'b']) {
    await servers.add(
      { id, origin: 'https://a', name: id, user: { id, name: id }, teamId: 't' },
      'login',
    )
    queryClient.setQueryData(keys.messages(id, 'chat'), `private-${id}`)
  }
  void persistQueryClientSave({ queryClient, ...persistOptions })
  await jest.advanceTimersByTimeAsync(2000)
  await servers.expire('a')
  expect(queryClient.getQueryData(keys.messages('a', 'chat'))).toBeUndefined()
  expect(mockKv.get(CACHE)).not.toContain('private-a')
  await jest.advanceTimersByTimeAsync(2000)
  expect(mockKv.get(CACHE)).not.toContain('private-a')
  expect(mockKv.get(CACHE)).toContain('private-b')
  expect(servers.signedIn('b')).toBe(true)
})
