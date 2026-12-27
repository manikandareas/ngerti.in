import { live } from './live'

import type { Place } from './read'
import type { Message } from './stored'
import type { runTurn, TurnEnd, TurnEvent } from '../../api/turn'

type Call = Parameters<typeof runTurn>[0] & { end: (end: TurnEnd) => void }
const mockCalls: Call[] = []

jest.mock('../../api/queries', () => ({
  keys: { conversation: () => ['one'], conversations: () => ['all'] },
  queryClient: { invalidateQueries: () => Promise.resolve() },
}))
jest.mock('../../api/turn', () => ({
  runTurn: jest.fn(
    (options: Call) =>
      new Promise((end) => {
        mockCalls.push({ ...options, end })
        options.signal.addEventListener('abort', () => end('stopped'))
      }),
  ),
}))

let count = 0
const at = (): Place => ({ api: {}, server: { id: 's', teamId: 't' }, id: `c${++count}` }) as Place
const message = { id: 'm1', role: 'user', at: 1, parts: [{ type: 'text', text: 'Hai' }] } as Message
const body = (place: Place, streamId = 'r1') => ({
  id: place.id,
  teamId: 't',
  streamId,
  messages: [],
})
const last = () => mockCalls.at(-1)!
const settled = () => new Promise(setImmediate)
const text = (delta: string): TurnEvent => ({ type: 'text-delta', id: 'x', delta })

beforeEach(() => {
  mockCalls.length = 0
  live.forgive()
})

test('a message counts as sent with the first event of its reply', async () => {
  const place = at()
  const leave = live.watch(place)
  const sent = jest.fn()

  void live.start(place, body(place), message).then(sent)
  await settled()
  expect(sent).not.toHaveBeenCalled()
  expect(live.get(place)).toBeUndefined()

  last().onEvent(text('Ha'))
  await settled()
  expect(sent).toHaveBeenCalled()
  expect(live.get(place)?.messages[0]).toBe(message)
  leave()
})

test('a message sent while nobody looks leaves no half reply behind', async () => {
  const place = at()
  const start = live.start(place, body(place), message)

  last().onEvent(text('Ha'))
  await start
  await settled()
  expect(last().signal.aborted).toBe(true)
  expect(live.get(place)).toBeUndefined()
})

test('a refusal keeps the message with its reason, and shows no reply', async () => {
  const place = at()
  const start = live.start(place, body(place), message)

  last().onEvent({ type: 'error', errorCode: 'quota_exceeded', errorText: 'Limit reached' })
  await expect(start).rejects.toMatchObject({ code: 'quota_exceeded', message: 'Limit reached' })
  last().end('failed')
  await settled()
  expect(live.get(place)).toBeUndefined()
})

test('a queued message is on the server', async () => {
  const place = at()
  const start = live.start(place, body(place), message)

  last().onEvent({ type: 'queued' })
  await expect(start).resolves.toBeUndefined()
})

test('a paused reply goes on from the next event, and leaving stops only the listening', async () => {
  const place = at()
  const leave = live.watch(place)

  live.follow(place, 'r1')
  last().onEvent(text('Ha'))
  last().onEvent(text('lo'))
  live.pause(place)
  await settled()
  live.follow(place, 'r1')
  expect(mockCalls).toHaveLength(2)
  expect(last()).toMatchObject({ resume: true, body: { streamId: 'r1', resumeFrom: 2 } })

  // The same reply is not followed twice.
  live.follow(place, 'r1')
  expect(mockCalls).toHaveLength(2)

  leave()
  expect(last().signal.aborted).toBe(true)
  expect(live.get(place)).toBeUndefined()
})

test('a reply that cannot be followed is given up after three tries, until the app returns', async () => {
  const place = at()

  for (let i = 0; i < 5; i++) {
    const before = mockCalls.length

    live.follow(place, 'gone')
    if (mockCalls.length === before) break
    last().onEvent({ type: 'error', errorCode: 'stream_not_resumable' })
    last().end('failed')
    await settled()
  }
  expect(mockCalls).toHaveLength(3)
  live.forgive()
  live.follow(place, 'gone')
  expect(mockCalls).toHaveLength(4)
})

test('expired authentication keeps a task pending for the next login', async () => {
  const place = at()
  const start = live.start(place, body(place), message)

  last().onEvent({ type: 'error', errorCode: 'unauthorized', status: 401 })
  await expect(start).rejects.toMatchObject({ status: 401 })
  last().end('failed')
})

test('only the open bubble reads text bursts, while completion publishes all text immediately', async () => {
  const place = at()
  const leave = live.watch(place)

  live.follow(place, 'r1')
  last().onEvent(text('first'))
  const initial = live.layout(place)
  const heard = jest.fn()
  const stop = live.subscribe(heard)

  for (const delta of [' ', 'second', ' ', 'third']) last().onEvent(text(delta))
  expect(live.layout(place)).toBe(initial)
  expect(heard).not.toHaveBeenCalled()
  expect(live.get(place)?.messages.at(-1)?.parts[0]).toMatchObject({ text: 'first second third' })
  last().end('complete')
  await settled()
  expect(heard).toHaveBeenCalledTimes(1)
  expect(live.layout(place)).toBe(live.get(place))
  stop()
  leave()
})
