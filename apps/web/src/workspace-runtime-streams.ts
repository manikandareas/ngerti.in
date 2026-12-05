import { desktopPath } from '../electron/runtime-desktop-path.ts'

import { workspaceBindingKey } from './api/workspace-binding.ts'
import { withQuery } from './workspace-request.ts'

import type {
  DesktopTarget,
  LocalTerminalEvent,
  RuntimeDesktopEvent,
} from './api/local-terminal-types'

function openSocket(path: string) {
  const url = new URL(`/_workspace/streams/teams/${path}`, location.origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  return new WebSocket(url)
}

function send(socket: WebSocket, data: string) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 256 * 1024) {
    socket.close(4000, 'The runtime connection is congested')
    return
  }
  socket.send(data)
}

const desktops = new Map<string, WebSocket>()
const desktopEvents = new Set<(event: RuntimeDesktopEvent) => void>()
const terminalEvents = new Set<(event: LocalTerminalEvent) => void>()

type Terminal = {
  target: string
  socket: WebSocket
  ready: Promise<{ id: string; shell: string }>
  output: { data: string; size: number }[]
  bytes: number
  replayed: boolean
  resize?: ReturnType<typeof setTimeout>
}

const terminals = new Map<string, Terminal>()

export const workspaceRuntimeStreams = {
  async runtimeDesktopStart(id, { teamId, sessionId, display }: DesktopTarget) {
    if (desktops.has(id)) return
    if (desktops.size >= 8) throw new Error('Close a desktop before opening another one.')
    const socket = openSocket(
      `${encodeURIComponent(teamId)}/runtime-desktop/${desktopPath(sessionId)}/${display}`,
    )
    const emit = (event: RuntimeDesktopEvent) => {
      if (desktops.get(id) === socket) for (const listener of desktopEvents) listener(event)
    }
    desktops.set(id, socket)
    socket.addEventListener('open', () => emit({ id, type: 'open' }))
    socket.addEventListener('message', ({ data }) => {
      if (typeof data === 'string') emit({ id, type: 'data', data })
    })
    socket.addEventListener('close', () => {
      if (desktops.get(id) !== socket) return
      desktops.delete(id)
      for (const listener of desktopEvents) listener({ id, type: 'close' })
    })
  },
  async runtimeDesktopInput(id, data) {
    if (data.length > 64 * 1024) throw new Error('Desktop input is too large')
    const socket = desktops.get(id)
    if (socket) send(socket, data)
  },
  async runtimeDesktopClose(id) {
    const socket = desktops.get(id)
    desktops.delete(id)
    socket?.close()
  },
  onRuntimeDesktopEvent(listener) {
    desktopEvents.add(listener)
    return () => {
      desktopEvents.delete(listener)
    }
  },
  async localTerminalStart(id, cols, rows, target) {
    if (!target) throw new Error('Select a conversation runtime to open its terminal.')
    const path = `${encodeURIComponent(target.teamId)}/${target.projectWorkspace ? 'project-terminal' : 'runtime-terminal'}/${encodeURIComponent(target.sessionId)}`
    const targetKey = JSON.stringify([
      path,
      target.actionId ?? null,
      target.repository ?? null,
      target.expectedWorkspace ? workspaceBindingKey(target.expectedWorkspace) : null,
    ])
    const existing = terminals.get(id)
    if (existing?.target === targetKey) return existing.ready
    if (existing) throw new Error('This tab already has a terminal from another conversation.')
    if (terminals.size >= 8) throw new Error('Close a runtime terminal before opening another one.')
    const socket = openSocket(
      withQuery(path, {
        cols,
        rows,
        ...(target.projectWorkspace && target.actionId ? { actionId: target.actionId } : {}),
        ...(target.projectWorkspace && target.repository ? { repository: target.repository } : {}),
        ...(target.projectWorkspace && target.expectedWorkspace
          ? { expectedWorkspace: JSON.stringify(target.expectedWorkspace) }
          : {}),
      }),
    )
    const decoder = new TextDecoder()
    const emit = (event: LocalTerminalEvent) => {
      for (const listener of terminalEvents) listener(event)
    }
    let session: Terminal
    const started = new Promise<{ id: string; shell: string }>((resolve, reject) => {
      let ready = false
      let exitCode = -1
      const timer = setTimeout(() => {
        reject(new Error('Runtime terminal connection timed out'))
        socket.close()
      }, 30_000)
      socket.addEventListener('close', () => {
        clearTimeout(timer)
        clearTimeout(session.resize)
        reject(new Error('Runtime terminal disconnected'))
        if (terminals.get(id) !== session) return
        terminals.delete(id)
        if (ready) emit({ id, type: 'exit', code: exitCode })
      })
      socket.addEventListener('message', ({ data }) => {
        if (terminals.get(id) !== session) return
        try {
          if (typeof data !== 'string' || data.length > 32 * 1024)
            throw new Error('Invalid terminal frame')
          const frame = JSON.parse(data)
          if (frame.type === 'ready') {
            ready = true
            clearTimeout(timer)
            resolve({
              id,
              shell: typeof frame.label === 'string' && frame.label ? frame.label : 'Runtime',
            })
          } else if (
            frame.type === 'data' &&
            typeof frame.data === 'string' &&
            Number.isSafeInteger(frame.sequence)
          ) {
            const bytes = Uint8Array.from(atob(frame.data), (character) => character.charCodeAt(0))
            const output = decoder.decode(bytes, { stream: true })
            if (output) {
              session.output.push({ data: output, size: output.length })
              session.bytes += output.length
              while (session.bytes > 256 * 1024 || session.output.length > 2048) {
                const first = session.output.shift()
                if (first) session.bytes -= first.size
              }
              emit({ id, type: 'data', data: output })
            }
            send(socket, JSON.stringify({ type: 'ack', sequence: frame.sequence }))
          } else if (frame.type === 'error') {
            reject(
              new Error(
                typeof frame.message === 'string' ? frame.message : 'Runtime terminal unavailable',
              ),
            )
            socket.close()
          } else if (frame.type === 'exit') {
            exitCode = Number.isSafeInteger(frame.code) ? frame.code : -1
            socket.close()
          }
        } catch {
          socket.close(4000, 'Invalid terminal frame')
        }
      })
    })
    session = { target: targetKey, socket, ready: started, output: [], bytes: 0, replayed: false }
    terminals.set(id, session)
    return started
  },
  async localTerminalInput(id, data) {
    if (new TextEncoder().encode(data).length > 16384)
      throw new Error('Terminal input is too large')
    const session = terminals.get(id)
    if (session) send(session.socket, JSON.stringify({ type: 'input', data }))
  },
  async localTerminalResize(id, cols, rows) {
    const session = terminals.get(id)
    if (!session) return
    clearTimeout(session.resize)
    session.resize = setTimeout(
      () => send(session.socket, JSON.stringify({ type: 'resize', cols, rows })),
      75,
    )
  },
  async localTerminalReplay(id) {
    const session = terminals.get(id)
    if (!session) return
    const resumed = session.replayed
    session.replayed = true
    for (const listener of terminalEvents) {
      for (const frame of session.output) listener({ id, type: 'data', data: frame.data })
      listener({ id, type: 'replayed', resumed })
    }
  },
  async localTerminalClose(id) {
    const session = terminals.get(id)
    terminals.delete(id)
    if (!session) return
    clearTimeout(session.resize)
    session.socket.close()
  },
  onLocalTerminalEvent(listener) {
    terminalEvents.add(listener)
    return () => {
      terminalEvents.delete(listener)
    }
  },
} satisfies Partial<Window['api']>

export function closeWorkspaceRuntimeStreams() {
  for (const id of desktops.keys()) void workspaceRuntimeStreams.runtimeDesktopClose(id)
  for (const id of terminals.keys()) void workspaceRuntimeStreams.localTerminalClose(id)
}
