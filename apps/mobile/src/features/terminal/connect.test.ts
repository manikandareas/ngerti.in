import { AppState } from 'react-native'

import { connectTerminal } from './connect'

import type { TerminalState } from './connect'
import type { Server } from '../../api/servers'

let mockIds = 0

jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${String(++mockIds)}` }))
jest.mock('../../api/servers', () => ({ servers: { token: () => Promise.resolve('secret') } }))

class FakeSocket {
  static readonly all: FakeSocket[] = []
  sent: Record<string, unknown>[] = []
  closed = false
  onmessage?: (event: { data: string }) => void
  onclose?: (event: { code: number }) => void

  constructor(
    readonly url: string,
    _protocols: undefined,
    readonly options: { headers: Record<string, string> },
  ) {
    FakeSocket.all.push(this)
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>)
  }

  close() {
    this.closed = true
  }

  say(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
}

let appState: (status: string) => void
const states: TerminalState[] = []
const last = () => FakeSocket.all.at(-1)!
const query = () => new URL(last().url).searchParams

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

async function connect() {
  const terminal = connectTerminal(
    {
      server: { id: 's', origin: 'https://n.example', teamId: 't1' } as Server,
      sessionId: 'task',
      expectedWorkspace: undefined,
      cols: 40,
      rows: 20,
    },
    { state: (state) => states.push(state), output: jest.fn(), gap: jest.fn() },
  )

  await jest.advanceTimersByTimeAsync(0)

  return terminal
}

test('nothing but ack goes out before ready', async () => {
  const terminal = await connect()

  expect(last().url.startsWith('wss://n.example/teams/t1/project-terminal/task?')).toBe(true)
  expect(last().options.headers.Authorization).toBe('Bearer secret')
  expect(terminal.input('ls')).toBe(false)
  terminal.resize(80, 24)
  last().say({ type: 'data', sequence: 1, data: 'YQ==' })
  expect(last().sent).toEqual([{ type: 'ack', sequence: 1 }])

  last().say({ type: 'ready', label: 'Box' })
  expect(terminal.input('ls')).toBe(true)
  expect(last().sent.slice(1)).toEqual([
    { type: 'resize', cols: 80, rows: 24 },
    { type: 'input', data: 'ls' },
  ])
  terminal.close()
  expect(last().sent.at(-1)).toEqual({ type: 'detach' })
  expect(last().closed).toBe(true)
})

test('a drop and a return from the background attach to the same shell', async () => {
  const terminal = await connect()
  const id = terminal.terminalId()

  last().say({ type: 'ready' })
  last().say({ type: 'data', sequence: 7, data: 'YQ==' })
  last().onclose!({ code: 1006 })
  await jest.advanceTimersByTimeAsync(1000)

  expect([query().get('terminalId'), query().get('attach'), query().get('after')]).toEqual([
    id,
    '1',
    '7',
  ])
  last().say({ type: 'ready' })
  appState('background')
  expect(last().closed).toBe(true)
  appState('active')
  await jest.advanceTimersByTimeAsync(0)
  expect(FakeSocket.all).toHaveLength(3)
  expect(query().get('terminalId')).toBe(id)
})

test('it gives up, and access taken away ends at once', async () => {
  await connect()
  for (let i = 0; i < 6; i++) {
    last().onclose!({ code: 1006 })
    await jest.advanceTimersByTimeAsync(8000)
  }
  expect(states.at(-1)).toEqual({ state: 'ended', reason: 'lost' })
  // No shell was ever ready, so every try asked for a new one.
  expect(query().get('attach')).toBe('0')

  await connect()
  last().onclose!({ code: 4003 })
  expect(states.at(-1)).toEqual({ state: 'ended', reason: 'denied' })
})
