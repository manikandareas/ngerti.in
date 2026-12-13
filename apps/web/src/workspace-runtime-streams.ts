import { desktopPath } from '../host/runtime-desktop-path.ts'
import { withQuery } from './workspace-request.ts'
import type { DesktopTarget, RuntimeDesktopEvent } from './api/local-terminal-types'
import { openSocket, send } from './workspace-stream-socket.ts'
import { terminalStreams, closeTerminalStreams } from './workspace-terminal-streams.ts'

export {
  claimTerminalView,
  releaseTerminalView,
  detachTerminal,
} from './workspace-terminal-streams.ts'
export function openProjectBrowser(
  teamId: string,
  sessionId: string,
  expectedWorkspace: import('./api/workspace-binding').WorkspaceBinding,
  tab: string,
  profile: 'private' | 'task',
) {
  return openSocket(
    withQuery(encodeURIComponent(teamId) + '/project-browser/' + encodeURIComponent(sessionId), {
      expectedWorkspace: JSON.stringify(expectedWorkspace),
      tab,
      profile,
    }),
  )
}

const desktops = new Map<string, WebSocket>()
const desktopEvents = new Set<(event: RuntimeDesktopEvent) => void>()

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
  ...terminalStreams,
} satisfies Partial<Window['api']>

export function closeWorkspaceRuntimeStreams() {
  for (const id of desktops.keys()) void workspaceRuntimeStreams.runtimeDesktopClose(id)
  closeTerminalStreams()
}
