import { withDesktopRequests } from './desktop-pool.ts'

import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'
import type { SocketLike } from './tunnel-streams.ts'

const DISPLAY = 0
const IDLE_MS = 3 * 60_000

/** A personal display lives in this runtime's memory. Nothing in a Box pool,
 * a checkout, or a prior runtime can reserve it or keep a grant alive. */
export function personalScreen(
  connect: () => SocketLike,
  available: () => boolean,
  changed: () => void,
  now = Date.now,
) {
  let holder: { sessionId: string; until: number } | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  const viewers = new Set<SocketLike>()

  function invalidate() {
    const active = Boolean(holder)
    clearTimeout(idle)
    holder = undefined
    for (const viewer of viewers) viewer.close()
    viewers.clear()
    if (active) changed()
  }

  function expire() {
    if (holder && !viewers.size && holder.until <= now()) invalidate()
  }

  function touch() {
    if (!holder) return
    holder.until = now() + IDLE_MS
    clearTimeout(idle)
    idle = setTimeout(expire, IDLE_MS + 1)
    idle.unref()
  }

  async function open(sessionId: string) {
    expire()
    if (!available() || sessionId.length > 128)
      throw new Error('Open the signed-in desktop and check its screen sharing permissions.')
    if (holder && holder.sessionId !== sessionId)
      throw new Error('This screen is open in another session. Close it there first.')
    holder ??= { sessionId, until: 0 }
    touch()
    changed()
    return DISPLAY
  }

  function viewer(owner: string): SocketLike {
    expire()
    const reserved = holder
    const socket = connect()
    let opened = false

    socket.addEventListener('close', ({ code }) => {
      if (!viewers.delete(socket) || reserved !== holder) return
      if (code === 4499 || (code === 4498 && viewers.size === 0)) invalidate()
      else touch()
    })
    return {
      get readyState() {
        return socket.readyState
      },
      send(data) {
        if (!reserved || reserved !== holder || !available()) return socket.close()
        if (!opened) {
          try {
            const frame = JSON.parse(data)

            if (
              frame.t !== 'open' ||
              frame.viewer !== owner ||
              frame.sessionId !== reserved.sessionId ||
              frame.display !== DISPLAY ||
              viewers.size >= 4
            )
              return socket.close()
          } catch {
            return socket.close()
          }
          viewers.add(socket)
          opened = true
        }
        if (viewers.has(socket)) socket.send(data)
      },
      close: () => socket.close(),
      addEventListener: (name, listener) => socket.addEventListener(name, listener),
    }
  }

  return {
    invalidate,
    deps: (
      owner: string,
      status: () => LocalRuntimeTunnelStatus,
      instances?: (request: unknown) => Promise<unknown>,
    ) => ({
      instances: withDesktopRequests(open, instances),
      connectVnc: () => viewer(owner),
      status() {
        expire()
        const ready = available()
        return {
          ...status(),
          desktopOpen: ready,
          desktopInputLease: ready,
          desktops: ready && holder ? [{ display: DISPLAY, sessionId: holder.sessionId }] : [],
        }
      },
    }),
  }
}
