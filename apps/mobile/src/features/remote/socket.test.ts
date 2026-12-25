import { AppState } from 'react-native'

import { pointerEvent } from './rfb-input'
import { connectRemote } from './socket'

import type { RemoteState } from './socket'
import type { Server } from '../../api/servers'

const mockOpen = jest.fn(() => Promise.resolve({ display: 3 }))

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('../../api/servers', () => ({ servers: { token: () => Promise.resolve('secret') } }))
jest.mock('../../api/use-server', () => ({ apiFor: () => ({ send: mockOpen }) }))

class FakeSocket {
  static readonly all: FakeSocket[] = []
  sent: string[] = []
  closed = false
  onmessage?: (event: { data: string }) => void
  onclose?: (event: { code: number }) => void

  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.closed = true
  }
}

let appState: (status: string) => void
const states: RemoteState[] = []
const last = () => FakeSocket.all.at(-1)!
const say = (data: string) => last().onmessage!({ data })
const reply = (owner: string) => say(JSON.stringify({ t: 'control', owner }))
const bytes = () =>
  last()
    .sent.filter((data) => !data.startsWith('{'))
    .map((data) => Array.from(atob(data), (char) => char.charCodeAt(0)))

beforeEach(() => {
  jest.useFakeTimers()
  FakeSocket.all.length = 0
  states.length = 0
  global.WebSocket = FakeSocket as unknown as typeof WebSocket
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appState = listener as (status: string) => void

    return { remove: jest.fn() }
  })
})

async function watching() {
  const server = { id: 's', origin: 'https://n.example', teamId: 't1' } as Server
  const remote = connectRemote(server, { sessionId: 'task' }, (state) => states.push(state))

  await jest.advanceTimersByTimeAsync(0)
  say('UkZC')

  return remote
}

test('opens the desktop and keeps frames for a decoder that comes late', async () => {
  const remote = await watching()
  const frames: string[] = []

  remote.onFrame((frame) => frames.push(frame))
  remote.forward('aGFuZHNoYWtl')

  expect(mockOpen).toHaveBeenCalledWith('POST', '/teams/t1/runtime-desktop/task')
  expect(last().url).toBe('wss://n.example/teams/t1/runtime-desktop/task/3')
  expect(frames).toEqual(['UkZC'])
  expect(last().sent).toEqual(['aGFuZHNoYWtl'])
})

test('no input before the server says human, and busy goes on watching', async () => {
  const remote = await watching()

  remote.send(pointerEvent(1, 1, 1))
  remote.ask()
  remote.send(pointerEvent(1, 1, 1))
  expect(bytes()).toEqual([])
  reply('busy')
  expect(states.at(-1)).toEqual({ state: 'busy' })
  remote.ask()
  reply('human')
  remote.send(pointerEvent(1, 2, 0))
  expect(bytes()).toEqual([[5, 0, 0, 1, 0, 2]])
})

test('moves are limited, a release sends the last position and hands back', async () => {
  const remote = await watching()

  remote.ask()
  reply('human')
  for (let x = 1; x <= 100; x++) {
    remote.send(pointerEvent(x, 0, 1))
    await jest.advanceTimersByTimeAsync(10)
  }
  // One second of movement: at most 30 positions, and the press itself.
  expect(bytes().length).toBeLessThanOrEqual(31)
  remote.send(pointerEvent(200, 0, 1))
  remote.send(pointerEvent(201, 0, 1))
  remote.release()

  expect(bytes().at(-1)).toEqual([5, 0, 0, 201, 0, 0])
  expect(JSON.parse(last().sent.at(-1)!)).toEqual({ t: 'control', owner: 'agent', confirm: true })
  reply('agent')
  expect(states.at(-1)).toEqual({ state: 'watching' })
})

test('silence, the background and each close code end it with a reason', async () => {
  const remote = await watching()

  remote.ask()
  await jest.advanceTimersByTimeAsync(5000)
  expect(states.at(-1)).toEqual({ state: 'closed', reason: 'timeout' })
  expect(last().closed).toBe(true)

  await watching()
  appState('background')
  expect(states.at(-1)).toEqual({ state: 'closed', reason: 'left' })
  expect(last().closed).toBe(true)

  for (const [code, reason] of [
    [1008, 'denied'],
    [1009, 'too-large'],
    [1011, 'gone'],
    [1013, 'congested'],
    [1006, 'lost'],
  ] as const) {
    await watching()
    last().onclose!({ code })
    expect(states.at(-1)).toEqual({ state: 'closed', reason })
  }
})
