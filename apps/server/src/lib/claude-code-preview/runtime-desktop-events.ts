import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { clientInputFilter } from './rfb-client-input'
import type { DeviceRuntimeSocketDeps } from '@/lib/agent/devices/local-runtime/socket'
import type { WSEvents } from 'hono/ws'

/** A client-to-server RFB message in base64 (a few bytes; a clipboard paste at most), or a control frame. */
const MAX_FRAME_CHARS = 64 * 1024
const MAX_OUTPUT_CHARS = 256 * 1024

export type RuntimeDesktopTarget = {
  userId: string
  deviceId: string
  teamId: string
  sessionId: string
  display: number
  /** Who is watching: named in the lock when they take over, never a secret. */
  viewer: string
  inputLease?: true
  /** A dock browser tab instead of a display: the Desktop's `browserView` stream serves it. */
  tab?: { id: string; width: number; height: number }
}

/** Relays the client's frames to one `vnc` stream on the Box's tunnel and back. */
export function runtimeDesktopEvents(
  target: RuntimeDesktopTarget,
  deps: DeviceRuntimeSocketDeps = { bus: tunnelBus(), presence: runtimePresenceStore() },
): WSEvents {
  const { sessionId, display, viewer, tab, inputLease, ...device } = target
  // The viewer is the actor: revoking them closes this stream and nobody else's.
  const stream = new DeviceRuntimeSocket(
    { ...device, actorId: viewer, purpose: tab ? 'browserView' : 'vnc' },
    deps,
  )
  const input = clientInputFilter()
  let holding = false
  let pending: { take: boolean; notify: boolean } | undefined
  let ending = false
  const close = () => {
    ending = true
    stream.close()
  }
  // A control request never authorizes itself. Never forward a second request
  // until this connection's Computer has confirmed who owns the display.
  const forward = (data: string, reply: (message: string) => void): void => {
    if (data.startsWith('{')) {
      const frame = JSON.parse(data)

      if (pending || frame.t !== 'control' || !['agent', 'human'].includes(frame.owner))
        throw new Error('Invalid control request')
      input.transition()
      const take = frame.owner === 'human'

      if (inputLease) {
        holding = false
        pending = { take, notify: frame.confirm === true }
        stream.send(JSON.stringify({ t: 'control', owner: frame.owner, confirm: true }))
      } else if (frame.confirm === true) {
        reply(JSON.stringify({ t: 'control', owner: 'unsupported' }))
      } else {
        // Existing browser views and legacy clients on older Computers.
        holding = take
        stream.send(JSON.stringify({ t: 'control', owner: frame.owner }))
      }

      return
    }
    const bytes = input.push(Buffer.from(data, 'base64'), holding)

    if (!bytes) throw new Error('Invalid desktop frame')
    if (bytes.length) stream.send(bytes.toString('base64'))
  }

  return {
    onOpen(_event, ws) {
      stream.addEventListener('open', () => {
        stream.send(
          JSON.stringify(
            tab
              ? { t: 'open', sessionId, tab: tab.id, width: tab.width, height: tab.height }
              : {
                  t: 'open',
                  sessionId,
                  display,
                  viewer,
                  ...(display === 0 && inputLease
                    ? { teamId: device.teamId, deviceId: device.deviceId }
                    : {}),
                },
          ),
        )
      })
      stream.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string') return
        if (!tab && data.length > MAX_OUTPUT_CHARS) {
          close()
          ws.close(1009, 'Desktop frame is too large')

          return
        }
        if (inputLease && data.startsWith('{')) {
          try {
            const { t, owner } = JSON.parse(data)
            const expected = pending?.take ? ['human', 'busy', 'unsupported'] : ['agent']

            if (!pending || t !== 'control' || !expected.includes(owner))
              throw new Error('Unexpected desktop control reply')
            input.transition()
            holding = owner === 'human'
            if (pending.notify) ws.send(JSON.stringify({ t, owner }))
            else if (owner === 'busy' || owner === 'unsupported') {
              close()
              ws.close(1013, 'Desktop input is in use')
            }
            pending = undefined
          } catch {
            close()
            ws.close(1011, 'Invalid desktop control response')
          }

          return
        }
        input.server(Buffer.from(data, 'base64'))
        const peer = ws.raw as { sendText?: (text: string) => number } | undefined

        if (tab || !peer?.sendText) ws.send(data)
        else if (peer.sendText(data) <= 0) {
          // A slow viewer must release the tunnel rather than queue more frames.
          close()
          ws.close(1013, 'The desktop connection is congested')
        }
      })
      stream.addEventListener('close', () => {
        if (!ending) ws.close(1011, 'The desktop is gone')
      })
      void stream.connect()
    },
    onMessage(event, ws) {
      try {
        if (typeof event.data !== 'string' || event.data.length > MAX_FRAME_CHARS)
          throw new Error('Invalid desktop frame')
        forward(event.data, (message) => ws.send(message))
      } catch {
        close()
        ws.close(1008, 'Invalid desktop frame')
      }
    },
    onClose: close,
    onError: close,
  }
}
