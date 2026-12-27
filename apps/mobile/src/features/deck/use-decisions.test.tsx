import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native'
import { AppState } from 'react-native'

import { queryClient } from '../../api/queries'
import { servers } from '../../api/servers'

import { DecisionProvider, useDecisions } from './use-decisions'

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

// The module listens once, when it loads.
const appStateListeners = jest
  .mocked(AppState)
  .addEventListener.mock.calls.map(([, listener]) => listener as (status: AppStateStatus) => void)

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <DecisionProvider>{children}</DecisionProvider>
  </QueryClientProvider>
)
const iso = (at: number) => new Date(at).toISOString()

/** A server with one question and one command. Every test takes other IDs: marks outlive a test. */
function serve(id: string, { expiresIn = 60_000 } = {}) {
  const state = {
    question: true,
    command: true,
    answer: (): Promise<Response> => Promise.resolve(Response.json({ ok: true })),
  }
  const row = { sessionId: 's', teamId: 't', title: 'Aria', avatar: 'a', isOwner: true }
  const expiresAt = iso(Date.now() + expiresIn)
  const request = {
    id,
    status: 'open',
    category: 'preference',
    question: 'Which?',
    askedAt: iso(0),
  }
  const posts: [string, unknown][] = []

  mockFetch.mockImplementation((url, init) => {
    const { pathname, search, searchParams } = new URL(url)

    if (init.method === 'POST') {
      posts.push([pathname + search, JSON.parse(init.body as string)])

      return state.answer()
    }
    if (pathname.endsWith('/credential-access'))
      return Promise.resolve(Response.json({ enabled: false, requests: [] }))
    if (pathname.endsWith('/permissions')) {
      const waits = [
        {
          waitId: id,
          kind: 'execute',
          title: 'Bash',
          command: 'npm test',
          askedAt: iso(0),
          expiresAt,
        },
      ]

      return Promise.resolve(Response.json({ permissions: state.command ? waits : [] }))
    }
    const asks = state.question ? { inputRequests: [request] } : {}

    // Read before the command began to wait, and not again since.
    if (searchParams.get('pendingDecision') === 'true')
      return Promise.resolve(
        Response.json({
          conversations: state.question
            ? [{ ...row, ...asks, runtimeState: { state: 'active' } }]
            : [],
          nextCursor: null,
        }),
      )
    const requests = [{ waitId: id, kind: 'agent-permission', createdAt: 0 }]

    return Promise.resolve(
      Response.json({
        pages: [
          {
            conversations: [
              {
                ...row,
                ...asks,
                lastActiveAt: iso(0),
                runtimeState: { state: 'active', requests },
              },
            ],
            nextCursor: null,
          },
          ...Array.from({ length: 3 }, () => ({ conversations: [], nextCursor: null })),
        ],
      }),
    )
  })

  return { state, posts }
}

async function listed(id: string) {
  const { result } = await renderHook(() => useDecisions(), { wrapper })

  expect(result.current.loading).toBe(true)
  await waitFor(() => expect(result.current.loading).toBe(false))
  const keysNow = () => result.current.decisions.map(({ key }) => key)
  const card = (key: string) => result.current.decisions.find((decision) => decision.key === key)!

  return { result, keysNow, command: card(`permission:${id}`), question: card(`question:${id}`) }
}

beforeEach(async () => {
  jest.useFakeTimers()
  mockFetch.mockReset()
  await servers.add(
    { id: 'srv', origin: 'https://a', name: 's', user: { id: 'u', name: 'u' }, teamId: 't' },
    'nus_1',
  )
})
afterEach(async () => {
  await cleanup()
  queryClient.clear()
})

test('a held answer leaves the list on every screen, and undo brings it back', async () => {
  const { posts } = serve('one')
  const { result, keysNow, command } = await listed('one')
  const other = await renderHook(() => useDecisions(), { wrapper })

  expect(keysNow()).toEqual(['permission:one', 'question:one'])
  await act(() => result.current.answer(command, { kind: 'approve' }))
  expect(keysNow()).toEqual(['question:one'])
  expect(other.result.current.decisions).toHaveLength(1)

  await act(() => expect(other.result.current.undo('permission:one')).toBe(true))
  expect(keysNow()).toEqual(['permission:one', 'question:one'])
  await act(() => jest.advanceTimersByTimeAsync(4_000))
  expect(posts).toEqual([])
})

test('after 3.6 s it is sent once, and stays away while the lists still show it', async () => {
  const { posts } = serve('two')
  const { result, keysNow, command } = await listed('two')

  await act(() => {
    result.current.answer(command, { kind: 'approve' })
    result.current.answer(command, { kind: 'approve' })
  })
  await act(() => jest.advanceTimersByTimeAsync(10_000))
  expect(posts).toEqual([
    ['/agent/conversations/s/permissions/two?teamId=t', { decision: 'approved' }],
  ])
  expect(keysNow()).toEqual(['question:two'])
  expect(result.current.undo('permission:two')).toBe(false)
})

test('without a connection the card is back, marked, and can be answered again', async () => {
  const { state, posts } = serve('three')
  const { result, keysNow, question } = await listed('three')

  state.answer = () => Promise.reject(new TypeError('offline'))
  await act(() => result.current.answer(question, { kind: 'reply', choices: ['A'] }))
  await act(() => jest.advanceTimersByTimeAsync(3_600))
  expect(keysNow()).toContain('question:three')
  expect(result.current.failed).toEqual({ 'question:three': 'offline' })

  state.answer = () => Promise.resolve(Response.json({ ok: true }))
  await act(() => result.current.answer(question, { kind: 'snooze' }))
  expect(result.current.failed).toEqual({})
  await act(() => jest.advanceTimersByTimeAsync(3_600))
  expect(keysNow()).not.toContain('question:three')
  expect(posts).toHaveLength(2)
  // An hour later it asks again.
  await act(() => jest.advanceTimersByTimeAsync(3_600_000 + 60_000))
  expect(keysNow()).toContain('question:three')
})

const refuse = (code: string) => () =>
  Promise.resolve(Response.json({ error: { code, message: 'no' } }, { status: 409 }))

test('answered elsewhere: the card stays to say so, until it is put away', async () => {
  const { state, posts } = serve('four')
  const { result, keysNow, question } = await listed('four')

  state.question = false
  state.answer = refuse('decision_already_answered')
  await act(() => result.current.answer(question, { kind: 'reply', choices: ['A'] }))
  await act(() => jest.advanceTimersByTimeAsync(4_000))
  expect(result.current.failed).toEqual({ 'question:four': 'elsewhere' })
  expect(keysNow()).toContain('question:four')

  await act(() => result.current.answer(question, { kind: 'deny' }))
  expect(keysNow()).not.toContain('question:four')
  await act(() => jest.advanceTimersByTimeAsync(4_000))
  expect(posts).toHaveLength(1)
})

test('a question that changed is back in its new form, still to answer', async () => {
  const { state } = serve('five')
  const { result, keysNow, question } = await listed('five')

  state.answer = refuse('decision_changed')
  await act(() => result.current.answer(question, { kind: 'reply', choices: ['A'] }))
  await act(() => jest.advanceTimersByTimeAsync(4_000))
  expect(keysNow()).toContain('question:five')
  expect(result.current.failed).toEqual({ 'question:five': 'offline' })

  // Answered on the web after all: the old card does not come back.
  state.question = false
  await act(() => queryClient.invalidateQueries())
  await act(() => jest.advanceTimersByTimeAsync(100))
  expect(keysNow()).not.toContain('question:five')
  expect(result.current.failed).toEqual({})
})

test('with under 15 s left it goes at once, and a late one says its time is over', async () => {
  const { state, posts } = serve('six', { expiresIn: 5_000 })
  const { result, command } = await listed('six')

  state.command = false
  state.answer = async () => {
    await new Promise((resolve) => setTimeout(resolve, 6_000))

    return refuse('expired')()
  }
  await act(() => result.current.answer(command, { kind: 'deny' }))
  await act(() => jest.advanceTimersByTimeAsync(100))
  expect(posts).toHaveLength(1)
  await act(() => jest.advanceTimersByTimeAsync(7_000))
  expect(result.current.failed).toEqual({ 'permission:six': 'expired' })
})

test('leaving the app sends what is held', async () => {
  const { posts } = serve('seven')
  const { result, question } = await listed('seven')

  await act(() => result.current.answer(question, { kind: 'deny' }))
  await act(async () => {
    for (const listener of appStateListeners) listener('inactive')
    await jest.advanceTimersByTimeAsync(0)
  })
  expect(posts).toEqual([
    ['/agent/conversations/s/decisions/seven/resolve?teamId=t', { resolution: 'dismissed' }],
  ])
})

test('the same decision ID on another account has its own answer and undo', async () => {
  const { posts } = serve('same')
  const { result, command, keysNow } = await listed('same')

  await act(() => result.current.answer(command, { kind: 'approve' }))
  await act(async () => {
    await servers.add(
      { id: 'other', origin: 'https://b', name: 'b', user: { id: 'b', name: 'b' }, teamId: 't' },
      'nus_2',
    )
  })
  await waitFor(() => expect(keysNow()).toContain('permission:same'))
  expect(result.current.undo('permission:same')).toBe(false)
  await act(() => servers.activate('srv'))
  await act(() => expect(result.current.undo('permission:same')).toBe(true))
  await act(() => jest.advanceTimersByTimeAsync(4_000))
  expect(posts).toEqual([])
})
