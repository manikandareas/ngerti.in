import { failed } from './cua-host.ts'
import { fitFrame } from './cua-stream.ts'

import type { CuaToolResult } from './cua-host.ts'
import type { SocketEvent, SocketLike } from './tunnel-client.ts'

type Listener = (event: SocketEvent) => void

/** One step of `act`: `ref` is a snapshot ref or CSS selector, `value` what its action needs. */
export type BrowserStep = {
  do: 'click' | 'double_click' | 'hover' | 'type' | 'select' | 'press' | 'scroll' | 'wait'
  ref?: string
  value?: string
}

export type BrowserCall = {
  action:
    | 'act'
    | 'read'
    | 'tabs'
    | 'click'
    | 'double_click'
    | 'move'
    | 'hover'
    | 'scroll'
    | 'drag'
    | 'press'
    | 'type'
    | 'snapshot'
    | 'wait'
    | 'select'
    | 'back'
    | 'forward'
    | 'reload'
    | 'open'
    | 'dock'
    | 'focus'
    | 'close'
    | 'dock_open'
    | 'fetch'
    | 'download'
    | 'navigate'
    | 'eval'
    | 'screenshot'
    | 'show'
    | 'replay_start'
    | 'replay_stop'
    | 'replay_upload'
    | 'record_start'
    | 'record_stop'
  replay?: boolean
  replayRun?: string
  team: string
  /** The conversation calling; it sees and drives only the tabs it opened. */
  session: string
  tab?: number
  steps?: BrowserStep[]
  /** For `snapshot` and `read`: words to look for. */
  query?: string
  to?: { x: number; y: number }
  dx?: number
  dy?: number
  value?: string
  selector?: string
  point?: { x: number; y: number }
  /** A dock tab's workspace id, for `focus` and `close` from the iPhone's Dock panel. */
  dockTab?: string
  /** For `dock_open`: an app path, as New Tab and dock history name pages, or a workspace page key. */
  href?: string
  page?: string
  /** For `fetch`: a request of the phone's page, its body in base64. */
  method?: string
  headers?: Record<string, string>
  body?: string
  url?: string
  privateFill?: boolean
  script?: string
}

/**
 * One `local_browser` call on the device tunnel, in the `local_cua` frame
 * shape: the backend sends `{t:'call'}`, the result closes the stream.
 */
export class LocalBrowserStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<Listener>>()
  private started = false
  private readonly abort = new AbortController()
  private readonly run: (call: BrowserCall, signal: AbortSignal) => Promise<CuaToolResult>

  constructor(run: (call: BrowserCall, signal: AbortSignal) => Promise<CuaToolResult>) {
    this.run = run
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
    if (this.readyState !== 1 || this.started) return
    let message: { t?: string } & BrowserCall

    try {
      message = JSON.parse(data) as typeof message
    } catch {
      return
    }
    if (message.t !== 'call') return
    this.started = true
    void this.run(message, this.abort.signal)
      .catch((error: unknown) => failed(error instanceof Error ? error.message : String(error)))
      .then((result) => {
        if (this.readyState !== 1) return
        this.emit('message', { data: JSON.stringify({ t: 'result', result: fitFrame(result) }) })
        this.close()
      })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.abort.abort()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
