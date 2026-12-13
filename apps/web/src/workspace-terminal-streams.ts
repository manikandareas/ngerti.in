import { workspaceBindingKey } from './api/workspace-binding.ts'
import { withQuery } from './workspace-request.ts'
import type { LocalTerminalEvent } from './api/local-terminal-types'
import { openSocket, send } from './workspace-stream-socket.ts'

const terminalEvents = new Set<(event: LocalTerminalEvent) => void>()

type Terminal = {
  persistent: boolean
  sequence: number
  live: boolean
  stop?: () => void
  target: string
  socket: WebSocket
  ready: Promise<{ id: string; shell: string }>
  output: { data: string; size: number }[]
  bytes: number
  replayed: boolean
  resize?: ReturnType<typeof setTimeout>
}

const terminals = new Map<string, Terminal>()

// Cache only in this window. A cold start replays the host's bounded buffer.
const detached = new Map<string, Pick<Terminal, 'output' | 'bytes' | 'sequence' | 'target'>>()
const owners = new Map<string, string>()

export function claimTerminalView(id: string, view: string) {
  if (owners.has(id) && owners.get(id) !== view) return false
  owners.set(id, view)

  return true
}
export function releaseTerminalView(id: string, view: string) {
  if (owners.get(id) === view) owners.delete(id)
}
export function detachTerminal(id: string) {
  const session = terminals.get(id)

  if (session?.persistent) {
    send(session.socket, JSON.stringify({ type: 'detach' }))
    session.socket.close()
  }
}
export const terminalStreams = {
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
    const persistent = !!(target.projectWorkspace && target.persistent)
    const cache = detached.get(id)
    const previous = cache?.target === targetKey ? cache : undefined
    const attach = persistent && Boolean(target.reconnect || previous)
    const socket = openSocket(
      withQuery(path, {
        cols,
        rows,
        ...(persistent
          ? {
              terminalId: id,
              shell: target.shell ?? 'sh',
              attach: attach ? '1' : '0',
              after: previous?.sequence ?? 0,
            }
          : {}),
        ...(target.projectWorkspace && target.actionId
          ? { actionId: target.actionId, projectRevision: target.projectRevision }
          : {}),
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
    const started = new Promise<{ id: string; shell: string }>((resolve, reject) => {
      let ready = false
      let exitCode: number | undefined
      let terminalState: 'detached' | 'busy' | 'expired' = 'detached'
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
        if (persistent && exitCode === undefined) {
          if (terminalState !== 'expired' && (ready || previous)) {
            detached.set(id, {
              sequence: session.sequence,
              output: session.output,
              bytes: session.bytes,
              target: targetKey,
            })
            if (detached.size > 16) detached.delete(detached.keys().next().value!)
          }
          if (terminalState === 'expired') detached.delete(id)
          emit({ id, type: terminalState })
        } else {
          detached.delete(id)
          if (ready || exitCode !== undefined)
            emit({
              id,
              type: 'exit',
              code: exitCode ?? -1,
              ...(persistent
                ? {
                    output: session.output
                      .map((frame) => frame.data)
                      .join('')
                      .slice(-32768),
                  }
                : {}),
            })
          session.stop?.()
        }
      })
      socket.addEventListener('message', ({ data }) => {
        if (terminals.get(id) !== session) return
        try {
          if (typeof data !== 'string' || data.length > 32 * 1024)
            throw new Error('Invalid terminal frame')
          const frame = JSON.parse(data)

          if (frame.type === 'ready') {
            ready = true
            if (persistent) {
              detached.delete(id)
              emit({ id, type: 'connected' })
            }
            clearTimeout(timer)
            resolve({
              id,
              shell: typeof frame.label === 'string' && frame.label ? frame.label : 'Runtime',
            })
          } else if (frame.type === 'busy' || frame.type === 'expired') {
            terminalState = frame.type
            reject(
              new Error(
                frame.type === 'busy'
                  ? 'This terminal is open in another window.'
                  : 'This terminal expired. Start a new shell.',
              ),
            )
            socket.close()
          } else if (frame.type === 'gap') {
            const warning = '\r\n[Earlier output is no longer available]\r\n'

            session.output.push({ data: warning, size: warning.length })
            session.bytes += warning.length
            if (session.live) emit({ id, type: 'data', data: warning })
          } else if (
            frame.type === 'data' &&
            typeof frame.data === 'string' &&
            Number.isSafeInteger(frame.sequence)
          ) {
            if (frame.sequence <= session.sequence) {
              send(socket, JSON.stringify({ type: 'ack', sequence: frame.sequence }))

              return
            }
            session.sequence = frame.sequence
            const bytes = Uint8Array.from(atob(frame.data), (character) => character.charCodeAt(0))
            const output = decoder.decode(bytes, { stream: true })

            if (output) {
              session.output.push({ data: output, size: output.length })
              session.bytes += output.length
              while (session.bytes > 256 * 1024 || session.output.length > 2048) {
                const first = session.output.shift()

                if (first) session.bytes -= first.size
              }
              if (session.live) emit({ id, type: 'data', data: output })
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

    const session: Terminal = {
      target: targetKey,
      socket,
      ready: started,
      persistent,
      live: !persistent,
      sequence: previous?.sequence ?? 0,
      output: previous?.output ?? [],
      bytes: previous?.bytes ?? 0,
      replayed: !!previous,
    }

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
    session.live = true
    for (const listener of terminalEvents) {
      for (const frame of session.output) listener({ id, type: 'data', data: frame.data })
      listener({ id, type: 'replayed', resumed })
    }
  },
  async localTerminalClose(id) {
    const session = terminals.get(id)

    if (!session) return
    clearTimeout(session.resize)
    if (session.persistent) {
      await session.ready
      if (session.socket.readyState !== WebSocket.OPEN)
        throw new Error('Reconnect to confirm terminal exit.')
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(
          () => reject(new Error('Reconnect to confirm terminal exit.')),
          6000,
        )

        session.stop = () => {
          window.clearTimeout(timer)
          resolve()
        }
        send(session.socket, JSON.stringify({ type: 'terminate' }))
      })

      return
    }
    terminals.delete(id)
    session.socket.close()
  },
  onLocalTerminalEvent(listener) {
    terminalEvents.add(listener)

    return () => {
      terminalEvents.delete(listener)
    }
  },
} satisfies Partial<Window['api']>

export function closeTerminalStreams() {
  for (const [id, session] of terminals) {
    if (session.persistent) detachTerminal(id)
    else void terminalStreams.localTerminalClose(id)
  }
  detached.clear()
}
