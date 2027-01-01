import { readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import path from 'node:path'

import { claimDesktopInput, MAC_SCREEN } from './desktop-input.ts'

import type { SocketEvent, SocketLike } from './tunnel-client.ts'
import type { Socket } from 'node:net'

type Listener = (event: SocketEvent) => void

/** Xvnc for display :N listens on this port plus N (desktop-session.mjs). */
const VNC_BASE_PORT = 5900
// runtime-desktop-events caps each base64 message at 256 KiB. A single
// Unix socket read can contain an entire raw framebuffer update.
const FRAME_BYTES = 192 * 1024
/** The computer-use proxy forgets a human owner 30 s after the last renewal. */
const CONTROL_RENEW_MS = 20_000
/** Well inside the reaper's grace for a desktop opened by hand (desktop-session.mjs). */
const WATCHING_MS = 60_000

/**
 * One viewer of one session's desktop, multiplexed on the device tunnel like
 * the other streams. The first frame names the session, the display and the
 * viewer, and the display is connected only if its lock is that session's.
 * The backend filters RFB input until the host acknowledges ownership. Concurrent
 * viewers stay read-only. Only the controller can renew or give the display back.
 */
export class VncStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<Listener>>()
  private socket: Socket | undefined
  /** The display's control file, once the display is known. */
  private control = ''
  private viewer = ''
  private releaseInput?: () => void
  private renew: ReturnType<typeof setInterval> | undefined
  private watching: ReturnType<typeof setInterval> | undefined
  /** The display's lock names another session now. */
  private lost = false
  private held = () => false
  private readonly pool: string
  /** Where a display listens: Xvnc's TCP port, or a Mac's screen host socket. */
  private readonly port: (display: number) => number | string

  /** Told when the viewer takes the desktop over or hands it back. */
  private readonly handedOver?: (human: boolean) => void
  /** Where set, the only viewer admitted: a Mac's screen opens for its own account alone. */
  private readonly owner?: () => string | null

  constructor(
    pool: string,
    port: (display: number) => number | string = (display) => VNC_BASE_PORT + display,
    handedOver?: (human: boolean) => void,
    owner?: () => string | null,
  ) {
    this.pool = pool
    this.port = port
    this.handedOver = handedOver
    this.owner = owner
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()

    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  send(data: string): void {
    if (this.readyState !== 1) return
    if (!data.startsWith('{')) {
      // Every byte checks the display is still this session's, not just the timers.
      if (this.socket && this.stillHeld()) this.socket.write(Buffer.from(data, 'base64'))

      return
    }
    try {
      const frame = JSON.parse(data) as {
        t?: string
        sessionId?: string
        display?: number
        viewer?: string
        owner?: string
        confirm?: boolean
      }
      const { display, sessionId } = frame

      if (frame.t === 'open' && !this.socket && sessionId && typeof display === 'number')
        this.open(sessionId, display, frame.viewer ?? '')
      else if (frame.t === 'control' && this.control) {
        const requested = frame.owner === 'human'
        const granted = this.handOver(requested)

        if (frame.confirm === true) {
          const owner = !requested ? 'agent' : granted ? 'human' : 'busy'

          this.emit('message', { data: JSON.stringify({ t: 'control', owner }) })
        } else if (requested && !granted) this.close()
      } else throw new Error('Invalid desktop frame')
    } catch {
      this.close()
    }
  }

  /** The lock file is the authority on whose display this is (desktop-session.mjs). */
  private holder(display: number): string | undefined {
    try {
      const lock = JSON.parse(
        readFileSync(path.join(this.pool, `${String(display)}.lock`), 'utf8'),
      ) as { sessionId?: string }

      return lock.sessionId
    } catch {
      return undefined
    }
  }

  private open(sessionId: string, display: number, viewer: string): void {
    if (this.holder(display) !== sessionId) throw new Error('Not this agent’s display')
    if (this.owner && viewer !== this.owner()) throw new Error('Not this computer’s owner')
    this.viewer = viewer.replace(/[^\w-]/gu, '')
    this.control = path.join(this.pool, `${String(display)}.xdg`, 'instabox-control')
    this.held = () => this.holder(display) === sessionId
    // Someone is watching: a desktop opened by hand is not idle.
    const lock = path.join(this.pool, `${String(display)}.lock`)
    const touch = () => {
      if (!this.stillHeld()) return
      try {
        utimesSync(lock, new Date(), new Date())
      } catch {
        // The desktop is gone; the stream ends with its socket.
      }
    }

    const target = this.port(display)
    const socket = typeof target === 'string' ? connect(target) : connect(target, '127.0.0.1')

    this.socket = socket
    // A reconnect attempt to a dead socket must not extend the display lease.
    socket.once('connect', () => {
      if (this.readyState !== 1 || this.socket !== socket || !this.stillHeld()) return
      touch()
      this.watching = setInterval(touch, WATCHING_MS)
    })
    socket.on('data', (chunk: Buffer) => {
      if (!this.stillHeld()) return
      for (let i = 0; i < chunk.length && this.readyState === 1; i += FRAME_BYTES) {
        this.emit('message', { data: chunk.toString('base64', i, i + FRAME_BYTES) })
      }
    })
    socket.on('close', () => this.close())
    socket.on('error', () => this.close())
  }

  private handOver(toHuman: boolean): boolean {
    if (!toHuman) {
      if (this.releaseInput) this.release()

      return true
    }
    if (!this.stillHeld()) return false
    if (this.releaseInput) return true
    this.releaseInput = claimDesktopInput(this.owner ? MAC_SCREEN : this.control, this)
    if (!this.releaseInput) return false
    if (!this.writeControl(true)) {
      this.releaseInput()
      this.releaseInput = undefined

      return false
    }
    this.handedOver?.(true)
    this.renew = setInterval(() => {
      if (this.stillHeld() && !this.writeControl(true)) this.close()
    }, CONTROL_RENEW_MS)

    return true
  }

  private release(): void {
    clearInterval(this.renew)
    this.renew = undefined
    if (!this.lost && this.held()) this.writeControl(false)
    this.releaseInput?.()
    this.releaseInput = undefined
    this.handedOver?.(false)
  }

  /** The Linux proxy pauses input on a recent human lock. Mac input shares the host lease. */
  private writeControl(human: boolean): boolean {
    if (this.owner) return true
    try {
      writeFileSync(
        this.control,
        human ? `human ${this.viewer} ${String(Math.floor(Date.now() / 1000))}\n` : 'agent\n',
      )

      return true
    } catch {
      return false
    }
  }

  /** False, and the stream ended, once the display went to another session: its lock and control are not ours. */
  private stillHeld(): boolean {
    if (!this.lost && !this.held()) {
      this.lost = true
      this.close()
    }

    return !this.lost
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    // Hands back only a desktop still this session's; another's lock is not ours to write.
    if (this.releaseInput) this.release()
    clearInterval(this.watching)
    this.socket?.destroy()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
