import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native'
import { AppState } from 'react-native'

import { useConversations, useTeamEvents } from './hooks'
import { queryClient } from './queries'
import { servers } from './servers'

import type { ReactNode } from 'react'
import type { AppStateStatus } from 'react-native'

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>()

jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-network', () => ({
  addNetworkStateListener: () => ({ remove: () => undefined }),
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true }),
}))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('expo-secure-store', () => ({
  setItemAsync: () => Promise.resolve(),
  getItemAsync: () => Promise.resolve('nus_1'),
  deleteItemAsync: () => Promise.resolve(),
}))

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)
const json = (value: unknown) => Promise.resolve(new Response(JSON.stringify(value)))
const row = (sessionId: string, day: number) => ({
  sessionId,
  lastActiveAt: `2026-12-0${String(day)}T00:00:00.000Z`,
})
const page = (rows: unknown[], nextCursor: string | null = null) => ({
  conversations: rows,
  nextCursor,
  hasMore: nextCursor !== null,
})

beforeEach(async () => {
  jest.useFakeTimers()
  mockFetch.mockReset()
  await servers.add(
    { id: 's', origin: 'https://a', name: 's', user: { id: 'u', name: 'u' }, teamId: 't' },
    'nus_1',
  )
})
afterEach(async () => {
  // A query that loses its reader after `clear` would wait seven days to be dropped.
  await cleanup()
  queryClient.clear()
})

test('the list joins every page of every listing, newest first', async () => {
  mockFetch.mockImplementation((url) => {
    if (url.includes('sidebar=true'))
      return json({
        pages: [page([row('a', 5)], 'next'), page([row('b', 7)]), page([row('c', 6)]), page([])],
      })
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      teamId: 't',
      archived: 'exclude',
      sort: 'activity',
      limit: '100',
      scope: 'mine',
      cursor: 'next',
    })

    return json(page([row('d', 1), row('a', 5)]))
  })

  const { result } = await renderHook(() => useConversations(), { wrapper })

  await waitFor(() => expect(result.current.data).toBeDefined())
  expect(result.current.data?.map((item) => item.sessionId)).toEqual(['b', 'c', 'a', 'd'])
  expect(mockFetch).toHaveBeenCalledTimes(2)
})

test('the stream follows the foreground and the session', async () => {
  // TanStack Query listens too.
  const listeners: ((next: AppStateStatus) => void)[] = []

  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener)

    return { remove: () => undefined }
  })
  // A stream that stays open until its request is cancelled.
  mockFetch.mockImplementation(() => Promise.resolve(new Response(new ReadableStream())))

  const go = (next: AppStateStatus) =>
    act(() => {
      Object.assign(AppState, { currentState: next })
      for (const listener of listeners) listener(next)
    })
  const open = () => mockFetch.mock.calls.filter(([, init]) => !init.signal?.aborted).length

  await renderHook(() => useTeamEvents(), { wrapper })
  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1))
  expect(mockFetch.mock.calls[0][0]).toBe('https://a/teams/t/agent-changes')

  await go('inactive')
  expect([mockFetch.mock.calls.length, open()]).toEqual([1, 1])
  await go('background')
  expect(open()).toBe(0)
  await go('active')
  await waitFor(() => expect(open()).toBe(1))

  await act(() => servers.expire('s'))
  expect(open()).toBe(0)
})
