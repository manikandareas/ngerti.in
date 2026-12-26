// The socket to a Task's shell. The shell lives on the Computer, so a dropped socket or an app
// sent to the background attaches again to the same one.
import { randomUUID } from 'expo-crypto'
import { AppState } from 'react-native'

import { servers } from '../../api/servers'

import { splitInput } from './keys'
import { createFrames } from './session'

import type { Server } from '../../api/servers'
import type { expectedWorkspace } from '../code/groups'

export type TerminalState =
  | { state: 'connecting' }
  | { state: 'open'; label: string }
  | {
      state: 'ended'
      /** `denied`: access was taken away. `lost`: no way back to the shell. */
      reason: 'exit' | 'expired' | 'busy' | 'error' | 'denied' | 'lost'
      code?: number
      message?: string
    }

type Options = {
  server: Server
  sessionId: string
  expectedWorkspace: ReturnType<typeof expectedWorkspace>
  cols: number
  rows: number
  shell?: 'bash' | 'sh' | 'zsh'
  /** A shell this screen left running: it is attached, and its recent output replayed. */
  terminalId?: string
}
type Listener = {
  state: (state: TerminalState) => void
  /** Bytes for the emulator. One character can be split over two calls. */
  output: (base64: string) => void
  /** Some output is gone for good. */
  gap: () => void
}

const RETRIES = 5
const WAIT_MS = 1000
const MAX_WAIT_MS = 8000
// React Native takes headers as a third argument, which the DOM type does not have.
const Socket = () =>
  WebSocket as unknown as new (
    url: string,
    protocols: undefined,
    options: { headers: Record<string, string> },
  ) => WebSocket

export function connectTerminal(options: Options, listener: Listener) {
  const { server, sessionId } = options
  let { cols, rows } = options
  // `attach` once the server has a shell under this id.
  let attach = options.terminalId !== undefined
  let terminalId = options.terminalId ?? randomUUID()
  let frames = createFrames()
  let socket: WebSocket | undefined
  let ready = false
  let over = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  // A socket that was asked for but not made yet is dropped if this moves on.
  let turn = 0

  const send = (frame: object) => socket?.send(JSON.stringify(frame))

  function drop(): void {
    turn++
    clearTimeout(timer)
    const old = socket

    socket = undefined
    // `detach` keeps the shell. Before `ready` the server would refuse the frame.
    if (ready) old?.send(JSON.stringify({ type: 'detach' }))
    ready = false
    old?.close()
  }

  function end(state: Omit<TerminalState & { state: 'ended' }, 'state'>): void {
    over = true
    drop()
    subscription.remove()
    listener.state({ state: 'ended', ...state })
  }

  function retry(): void {
    drop()
    if (++failures > RETRIES) return end({ reason: 'lost' })
    listener.state({ state: 'connecting' })
    timer = setTimeout(() => void open(), Math.min(WAIT_MS * 2 ** (failures - 1), MAX_WAIT_MS))
  }

  function read(raw: string): void {
    const { event, reply } = frames.read(raw)

    if (reply) socket?.send(reply)
    if (!event) return
    if (event.type === 'output') return listener.output(event.base64)
    if (event.type === 'gap') return listener.gap()
    if (event.type === 'ready') {
      ready = true
      attach = true
      failures = 0
      // The size may have changed since the address was written.
      send({ type: 'resize', cols, rows })

      return listener.state({ state: 'open', label: event.label })
    }
    // Our own dropped connection can hold the shell for a moment.
    if (event.reason === 'busy' && attach) return retry()
    end({ reason: event.reason, code: event.code, message: event.message })
  }

  async function open(): Promise<void> {
    const mine = ++turn
    const token = await servers.token(server.id, server)

    if (mine !== turn || over) return
    if (!token) return end({ reason: 'denied' })
    if (!attach) {
      terminalId = randomUUID()
      frames = createFrames()
    }
    const query = new URLSearchParams({
      terminalId,
      attach: attach ? '1' : '0',
      shell: options.shell ?? 'sh',
      after: String(attach ? frames.sequence : 0),
      cols: String(cols),
      rows: String(rows),
      expectedWorkspace: JSON.stringify(options.expectedWorkspace),
    })
    const path = `/teams/${encodeURIComponent(server.teamId)}/project-terminal/${encodeURIComponent(sessionId)}`
    const next = new (Socket())(
      `${server.origin.replace(/^http/, 'ws')}${path}?${query.toString()}`,
      undefined,
      { headers: { Authorization: `Bearer ${token}` } },
    )

    socket = next
    next.onmessage = ({ data }) => {
      if (socket === next && typeof data === 'string') read(data)
    }
    next.onclose = ({ code }) => {
      if (socket !== next) return
      // The server has closed it: nothing more can be sent.
      socket = undefined
      ready = false
      if (code === 4003 || code === 1008) end({ reason: 'denied' })
      else retry()
    }
  }

  const subscription = AppState.addEventListener('change', (status) => {
    if (status === 'background') {
      drop()
      listener.state({ state: 'connecting' })
    } else if (status === 'active' && !socket) {
      drop()
      failures = 0
      void open()
    }
  })

  listener.state({ state: 'connecting' })
  void open()

  return {
    /** To attach to this shell again from a later screen. */
    terminalId: (): string => terminalId,
    /** `false` while there is no shell to take it. */
    input(text: string): boolean {
      if (!ready) return false
      // shortcut: the server drops a paste of more than 32 frames (512 KB); pace it if needed.
      for (const data of splitInput(text)) send({ type: 'input', data })

      return true
    },
    resize(nextCols: number, nextRows: number): void {
      cols = nextCols
      rows = nextRows
      if (ready) send({ type: 'resize', cols, rows })
    },
    /** Ends the shell; its `exit` follows. */
    terminate(): void {
      if (ready) send({ type: 'terminate' })
    },
    /** The screen leaves: the shell keeps running. */
    close(): void {
      over = true
      drop()
      subscription.remove()
    },
  }
}
