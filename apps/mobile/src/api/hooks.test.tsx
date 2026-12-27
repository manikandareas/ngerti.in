import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native'
import { AppState } from 'react-native'

import { keyOf, usePages } from '../features/account/query'

import { useConversations, useRoutines, useTeamEvents } from './hooks'
import { queryClient } from './queries'
import { servers } from './servers'

import type { ReactNode } from 'react'
import type { AppStateStatus } from 'react-native'

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>()

let mockFocused = true

jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }))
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
  mockFocused = true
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

  const { result } = await renderHook(() => useConversations({ poll: true }), { wrapper })

  await waitFor(() => expect(result.current.data).toBeDefined())
  expect(result.current.data?.map((item) => item.sessionId)).toEqual(['b', 'c', 'a', 'd'])
  expect(mockFetch).toHaveBeenCalledTimes(2)
})

test('a turn starting outside the phone is picked up even without another event', async () => {
  mockFetch.mockImplementation(() =>
    json({ pages: [page([row('a', 1)]), page([]), page([]), page([])] }),
  )
  const { result } = await renderHook(() => useConversations({ poll: true }), { wrapper })

  await waitFor(() => expect(result.current.data).toHaveLength(1))
  mockFetch.mockImplementation(() =>
    json({
      pages: [
        page([{ ...row('a', 2), runtimeState: { state: 'active' } }]),
        page([]),
        page([]),
        page([]),
      ],
    }),
  )
  await act(async () => jest.advanceTimersByTimeAsync(30_000))
  await waitFor(() => expect(result.current.data?.[0].runtimeState?.state).toBe('active'))
  expect(mockFetch).toHaveBeenCalledTimes(2)
})

test('an audit list restored from disk sends no cursor for its first page', async () => {
  const key = keyOf('audit')

  queryClient.setQueryData(key('s', 't'), { pages: [{ nextCursor: 'older' }], pageParams: [null] })
  mockFetch.mockImplementation(() => json({ nextCursor: 'older' }))
  const { result } = await renderHook(
    () =>
      usePages(
        key,
        (api, teamId, cursor) =>
          api.get<{ nextCursor: string }>('/agent-journal', { teamId, cursor }),
        (data) => data.nextCursor,
      ),
    { wrapper },
  )

  await act(async () => {
    await result.current.refetch()
  })
  await act(async () => {
    await result.current.fetchNextPage()
  })
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
    'https://a/agent-journal?teamId=t',
    'https://a/agent-journal?teamId=t&cursor=older',
  ])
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

test('a hidden tab stops polling and catches up on return', async () => {
  mockFetch.mockImplementation(() => json([]))
  const { result, rerender } = await renderHook(() => useRoutines(), { wrapper })

  await waitFor(() => expect(result.current.data).toEqual([]))
  mockFocused = false
  await rerender({})
  await act(async () => jest.advanceTimersByTimeAsync(90_000))
  expect(mockFetch).toHaveBeenCalledTimes(1)
  mockFocused = true
  await rerender({})
  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2))
})

test('opening the stream during restore marks the cache stale without a second read', async () => {
  const key = ['s', 'conversations', 't']

  queryClient.setQueryData(key, [])
  mockFetch.mockImplementation(() => Promise.resolve(new Response(new ReadableStream())))
  const { result } = await renderHook(() => useTeamEvents(), { wrapper })

  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1))
  await act(async () => result.current())
  expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
  expect(mockFetch).toHaveBeenCalledTimes(1)
})
