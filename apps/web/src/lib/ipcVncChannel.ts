import { api } from '../api'

import type { DesktopTarget } from '../api/local-terminal-types'

export type DesktopControl = 'human' | 'agent' | 'busy' | 'unsupported'
type Handler<E> = ((event: E) => void) | null

function toBytes(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)

  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

  return bytes.buffer
}

function toBase64(data: ArrayBuffer | ArrayBufferView): string {
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  let binary = ''

  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary)
}

/**
 * The WebSocket surface noVNC attaches to, over the main process's socket to a
 * conversation's desktop: frames cross IPC as base64 and become the bytes RFB
 * expects here. Taking the desktop over is a control frame on the same stream.
 */
export class IpcVncChannel {
  // A successful upgrade can already have prompted the owner, even if the
  // RFB handshake never completes. A missing, newly published display cannot.
  accepted = false
  readyState: number = WebSocket.CONNECTING
  binaryType = 'arraybuffer'
  protocol = ''
  onopen: Handler<Event> = null
  onmessage: Handler<{ data: ArrayBuffer }> = null
  onclose: Handler<CloseEvent> = null
  onerror: Handler<Event> = null
  oncontrol?: (owner: DesktopControl) => void
  onframe?: () => void
  private pending?: ReturnType<typeof setTimeout>
  private readonly id: string
  private readonly stop: () => void

  constructor(id: string) {
    this.id = id
    this.stop = api.onRuntimeDesktopEvent((event) => {
      if (event.id !== id) return
      if (event.type === 'open') {
        this.accepted = true
        this.readyState = WebSocket.OPEN
        this.onopen?.(new Event('open'))
      } else if (event.type === 'data') {
        if (!event.data.startsWith('{')) {
          this.onmessage?.({ data: toBytes(event.data) })
          this.onframe?.()

          return
        }
        try {
          const { t, owner } = JSON.parse(event.data)

          if (
            !this.pending ||
            t !== 'control' ||
            !['human', 'agent', 'busy', 'unsupported'].includes(owner)
          ) {
            this.close()

            return
          }
          clearTimeout(this.pending)
          this.pending = undefined
          this.oncontrol?.(owner)
        } catch {
          this.close()
        }
      } else this.finish()
    })
  }

  /** Asks the main process for the socket; the stream's `open` arrives as an event. */
  open(target: DesktopTarget): this {
    api.runtimeDesktopStart(this.id, target).catch(() => {
      this.finish()
    })

    return this
  }

  send(data: ArrayBuffer | ArrayBufferView): void {
    if (this.readyState === WebSocket.OPEN) void api.runtimeDesktopInput(this.id, toBase64(data))
  }

  /** Who holds the desktop: a human viewer pauses the agent's input tools on it. */
  control(owner: 'human' | 'agent'): void {
    if (this.readyState !== WebSocket.OPEN || this.pending) return
    // Without confirmation the view stays read-only. Closing also drops a lost grant.
    this.pending = setTimeout(() => this.close(), 5000)
    void api
      .runtimeDesktopInput(this.id, JSON.stringify({ t: 'control', owner, confirm: true }))
      .catch(() => this.close())
  }

  close(): void {
    if (this.readyState === WebSocket.CLOSED) return
    void api.runtimeDesktopClose(this.id)
    this.finish()
  }

  private finish(): void {
    if (this.readyState === WebSocket.CLOSED) return
    clearTimeout(this.pending)
    this.pending = undefined
    this.readyState = WebSocket.CLOSED
    this.stop()
    // As with WebSocket, close fires after close() returns. noVNC arms its
    // disconnection timer while unwinding the call.
    queueMicrotask(() => this.onclose?.(new CloseEvent('close')))
  }
}
