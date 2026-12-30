import { QueryClient, QueryObserver } from '@tanstack/react-query'

import { ApiError } from './client'
import { mergeRefetches, queriesFor, watchTeam } from './events'
import { keys } from './queries'

import type { Api } from './client'
import type { TeamEvent } from './events'

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-network', () => ({
  addNetworkStateListener: () => ({ remove: () => undefined }),
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true }),
}))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('expo-secure-store', () => ({}))

const server = { id: 's', teamId: 't' }

beforeEach(() => {
  jest.useFakeTimers()
})

describe('queriesFor', () => {
  test('previews stay ephemeral and work updates leave the transcript alone', () => {
    expect(
      queriesFor(
        { sessionId: 'c', replyPreview: { id: 'm', botId: 'b', text: 'typing', posted: false } },
        server,
      ),
    ).toEqual([])
    expect(queriesFor({ sessionId: 'c', workOnly: true }, server)).toEqual([
      keys.work('s', 't', 'c'),
    ])
    expect(queriesFor({ sessionId: 'c', listingOnly: true }, server)).toEqual([
      keys.conversations('s', 't'),
    ])
  })
  test('a session event touches its conversation and the list', () => {
    expect(queriesFor({ sessionId: 'c' }, server)).toEqual([
      keys.conversations('s', 't'),
      keys.conversation('s', 'c'),
      keys.permissions('s', 'c'),
    ])
  })

  test('a question asked or answered also touches the list of questions', () => {
    expect(queriesFor({ sessionId: 'c', listingChanged: true }, server)).toContainEqual(
      keys.decisions('s', 't'),
    )
  })

  test('a board event touches its board only', () => {
    expect(queriesFor({ boardChanged: true, boardId: 'b', cardId: 'x' }, server)).toEqual([
      keys.board('s', 'b'),
    ])
  })

  test('a board that was made, renamed or removed also touches the list of boards', () => {
    expect(queriesFor({ boardChanged: true, boardId: 'b' }, server)).toEqual([
      keys.board('s', 'b'),
      keys.boards('s', 't'),
    ])
  })

  test('projectRegistry touches projects', () => {
    expect(queriesFor({ projectRegistry: true }, server)).toEqual([keys.projects('s', 't')])
  })

  test('a new connection touches everything of that server', () => {
    expect(queriesFor({ connected: true }, server)).toEqual([['s']])
  })
})

describe('mergeRefetches', () => {
  function shown(key: readonly unknown[], read: () => Promise<unknown>) {
    const client = new QueryClient()
    const observer = new QueryObserver(client, { queryKey: key, queryFn: read, staleTime: 60_000 })

    return { client, stop: observer.subscribe(() => undefined) }
  }

  test('events within 200 ms are one refetch', async () => {
    const read = jest.fn(() => Promise.resolve(1))
    const { client, stop } = shown(['s', 'list'], read)

    await jest.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(1)

    const refetches = mergeRefetches(client)

    refetches.add([['s', 'list']])
    await jest.advanceTimersByTimeAsync(150)
    refetches.add([['s', 'list'], ['s']])
    await jest.advanceTimersByTimeAsync(49)
    expect(read).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(1_000)
    expect(read).toHaveBeenCalledTimes(2)
    stop()
  })

  test('a slow read is not cancelled; it is read once more after it lands', async () => {
    const read = jest.fn(
      () => new Promise((resolve) => setTimeout(() => resolve(read.mock.calls.length), 1_000)),
    )
    const { client, stop } = shown(['s', 'list'], read)
    const refetches = mergeRefetches(client)

    for (let i = 0; i < 4; i++) {
      refetches.add([['s', 'list']])
      await jest.advanceTimersByTimeAsync(200)
    }
    expect(read).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(300)
    expect(client.getQueryData(['s', 'list'])).toBe(1)
    await jest.advanceTimersByTimeAsync(5_000)
    expect(read).toHaveBeenCalledTimes(2)
    stop()
  })

  test('nothing is read after it stopped', async () => {
    const read = jest.fn(() => Promise.resolve(1))
    const { client, stop } = shown(['s', 'list'], read)
    const refetches = mergeRefetches(client)

    await jest.advanceTimersByTimeAsync(0)
    refetches.add([['s']])
    refetches.stop()
    await jest.advanceTimersByTimeAsync(1_000)
    expect(read).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('watchTeam', () => {
  /** A stream the test writes to; it fails when its request is cancelled, as expo/fetch does. */
  function connection(signal: AbortSignal) {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start: (c) => (controller = c) })

    signal.addEventListener('abort', () => controller.error(new Error('aborted')))

    return {
      response: { body } as Response,
      send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
      end: () => controller.close(),
    }
  }

  function watched(answer?: (call: number) => Error | undefined) {
    const open: ReturnType<typeof connection>[] = []
    const calls: number[] = []
    const events: TeamEvent[] = []
    const stop = new AbortController()
    const raw = jest.fn((_path: string, init?: RequestInit) => {
      calls.push(Date.now())
      const error = answer?.(calls.length)

      if (error) return Promise.reject(error)
      open.push(connection(init!.signal!))

      return Promise.resolve(open.at(-1)!.response)
    })
    let done = false

    void watchTeam({ raw } as unknown as Api, 't', (event) => events.push(event), stop.signal).then(
      () => (done = true),
    )

    return { open, calls, events, raw, stop, isDone: () => done }
  }

  test('each kind of change arrives, and anything else is ignored', async () => {
    const team = watched()

    await jest.advanceTimersByTimeAsync(0)
    team.open[0].send(
      [
        ': ready',
        'data: {"sessionId":"c","revision":"r","listingChanged":true}',
        'data: {"boardChanged":true,"boardId":"b","cardId":"x"}',
        'data: {"projectRegistry":true}',
        'data: {"sessionId":7}',
        'data: "text"',
        '',
      ].join('\n\n'),
    )
    await jest.advanceTimersByTimeAsync(0)
    expect(team.raw.mock.calls[0][0]).toBe('/teams/t/agent-changes')
    expect(team.events).toEqual([
      { connected: true },
      { sessionId: 'c', revision: 'r', listingChanged: true },
      { boardChanged: true, boardId: 'b', cardId: 'x' },
      { projectRegistry: true },
    ])
    team.stop.abort()
    await jest.advanceTimersByTimeAsync(0)
    expect(team.isDone()).toBe(true)
  })

  test('heartbeats keep it open; 15 s without a byte opens a new one', async () => {
    const team = watched()

    for (let beat = 0; beat < 6; beat++) {
      await jest.advanceTimersByTimeAsync(10_000)
      team.open[0].send(': heartbeat\n\n')
    }
    expect(team.raw).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(14_999)
    expect(team.raw).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(501)
    expect(team.raw).toHaveBeenCalledTimes(2)
    expect(team.events).toEqual([{ connected: true }, { connected: true }])
    team.stop.abort()
  })

  test('it tries again after 0.5 s, doubling up to 30 s, and starts over once it hears a change', async () => {
    const team = watched((call) => (call <= 8 ? new TypeError('offline') : undefined))

    await jest.advanceTimersByTimeAsync(92_000)
    expect(team.calls.slice(1).map((at, i) => at - team.calls[i])).toEqual([
      500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ])
    team.open[0].send('data: {"projectRegistry":true}\n\n')
    await jest.advanceTimersByTimeAsync(0)
    team.open[0].end()
    await jest.advanceTimersByTimeAsync(500)
    expect(team.calls).toHaveLength(10)
    team.stop.abort()
  })

  test.each([401, 403, 404])('%i ends it for good', async (status) => {
    const team = watched(() => new ApiError(status, 'no', 'no'))

    await jest.advanceTimersByTimeAsync(60_000)
    expect(team.raw).toHaveBeenCalledTimes(1)
    expect(team.isDone()).toBe(true)
  })

  test('nothing is told after it was stopped', async () => {
    const team = watched()

    team.stop.abort()
    await jest.advanceTimersByTimeAsync(60_000)
    expect(team.events).toEqual([])
    expect(team.raw).toHaveBeenCalledTimes(1)
    expect(team.isDone()).toBe(true)
  })
})
