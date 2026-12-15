import { expect, test } from 'bun:test'

import {
  closeWorkspaceRuntimeStreams,
  workspaceRuntimeStreams as streams,
} from './workspace-runtime-streams.ts'

class FixtureSocket extends EventTarget {
  static readonly OPEN = 1
  static readonly sockets: FixtureSocket[] = []
  readonly sent: string[] = []
  readyState = 0
  bufferedAmount = 0

  constructor(readonly url: URL) {
    super()
    FixtureSocket.sockets.push(this)
  }

  open() {
    this.readyState = FixtureSocket.OPEN
    this.dispatchEvent(new Event('open'))
  }

  receive(data: string) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.readyState = 3
    this.dispatchEvent(new Event('close'))
  }
}

test('runtime panels scope their sockets and close them without carrying the session in the URL', async () => {
  const originalSocket = globalThis.WebSocket
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')

  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: new URL('https://ngertiin.example.test'),
  })
  globalThis.WebSocket = FixtureSocket as unknown as typeof WebSocket
  const desktopEvents: unknown[] = []
  const terminalEvents: unknown[] = []
  const offDesktop = streams.onRuntimeDesktopEvent((event) => desktopEvents.push(event))
  const offTerminal = streams.onLocalTerminalEvent((event) => terminalEvents.push(event))

  try {
    await streams.runtimeDesktopStart('display', {
      teamId: 'team',
      sessionId: 'runtime/local_A',
      display: 0,
    })
    const desktop = FixtureSocket.sockets[0]!

    expect(desktop.url.href).toBe(
      'wss://ngertiin.example.test/_workspace/streams/teams/team/runtime-desktop/runtime/local_A/0',
    )
    desktop.open()
    desktop.receive('UkZC')
    await streams.runtimeDesktopInput('display', '{"t":"control","owner":"human"}')
    expect(desktop.sent).toEqual(['{"t":"control","owner":"human"}'])
    expect(desktopEvents).toEqual([
      { id: 'display', type: 'open' },
      { id: 'display', type: 'data', data: 'UkZC' },
    ])

    const binding = {
      path: '/fixture',
      workspaceId: 'workspace',
      computer: { ownerId: 'owner', deviceId: 'computer' },
    }
    const target = {
      teamId: 'team',
      sessionId: 'task-1',
      projectWorkspace: true,
      expectedWorkspace: binding,
    }
    const started = streams.localTerminalStart('shell', 120, 42, target)
    const terminal = FixtureSocket.sockets[1]!

    expect(terminal.url.pathname).toBe('/_workspace/streams/teams/team/project-terminal/task-1')
    expect(terminal.url.searchParams.get('cols')).toBe('120')
    expect(terminal.url.searchParams.get('rows')).toBe('42')
    expect(JSON.parse(terminal.url.searchParams.get('expectedWorkspace')!)).toEqual(binding)
    terminal.open()
    terminal.receive(JSON.stringify({ type: 'ready', label: 'Fixture runtime' }))
    expect(await started).toEqual({ id: 'shell', shell: 'Fixture runtime' })
    expect(await streams.localTerminalStart('shell', 100, 40, target)).toEqual(await started)
    await expect(
      streams.localTerminalStart('shell', 120, 42, { ...target, sessionId: 'other' }),
    ).rejects.toThrow('another conversation')
    await expect(
      streams.localTerminalStart('shell', 120, 42, {
        ...target,
        expectedWorkspace: { ...binding, workspaceId: 'other' },
      }),
    ).rejects.toThrow('another conversation')
    terminal.receive(JSON.stringify({ type: 'data', data: '4oI=', sequence: 1 }))
    terminal.receive(JSON.stringify({ type: 'data', data: 'rA==', sequence: 2 }))
    expect(terminalEvents).toEqual([{ id: 'shell', type: 'data', data: '€' }])
    terminalEvents.length = 0
    await streams.localTerminalReplay('shell')
    expect(terminalEvents).toEqual([
      { id: 'shell', type: 'data', data: '€' },
      { id: 'shell', type: 'replayed', resumed: false },
    ])
    await streams.localTerminalInput('shell', 'fixture')
    expect(terminal.sent.map((frame) => JSON.parse(frame))).toEqual([
      { type: 'ack', sequence: 1 },
      { type: 'ack', sequence: 2 },
      { type: 'input', data: 'fixture' },
    ])

    desktop.bufferedAmount = 300 * 1024
    await streams.runtimeDesktopInput('display', 'overflow')
    expect(desktop.sent).toHaveLength(1)
    expect(desktopEvents.at(-1)).toEqual({ id: 'display', type: 'close' })
    closeWorkspaceRuntimeStreams()
    expect(terminal.readyState).toBe(3)
    expect(FixtureSocket.sockets).toHaveLength(2)

    const persistent = { ...target, persistent: true }
    const attached = streams.localTerminalStart('bound', 80, 25, persistent)
    const bound = FixtureSocket.sockets.at(-1)!

    bound.open()
    bound.receive(JSON.stringify({ type: 'ready' }))
    await attached
    for (const sequence of [1, 2, 2, 3])
      bound.receive(JSON.stringify({ type: 'data', data: btoa(String(sequence)), sequence }))
    terminalEvents.length = 0
    await streams.localTerminalReplay('bound')
    expect(terminalEvents).toEqual([
      { id: 'bound', type: 'data', data: '123' },
      { id: 'bound', type: 'replayed', resumed: false },
    ])

    // Real sockets report close asynchronously, after the account's cache has been cleared.
    bound.close = () => { bound.readyState = 2 }
    closeWorkspaceRuntimeStreams()
    bound.dispatchEvent(new Event('close'))
    const fresh = streams.localTerminalStart('bound', 80, 25, persistent)
    const next = FixtureSocket.sockets.at(-1)!

    next.open()
    next.receive(JSON.stringify({ type: 'ready' }))
    await fresh
    expect(next.url.searchParams.get('attach')).toBe('0')
    expect(next.url.searchParams.get('after')).toBe('0')
  } finally {
    closeWorkspaceRuntimeStreams()
    offDesktop()
    offTerminal()
    globalThis.WebSocket = originalSocket
    if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation)
    else Reflect.deleteProperty(globalThis, 'location')
  }
})
