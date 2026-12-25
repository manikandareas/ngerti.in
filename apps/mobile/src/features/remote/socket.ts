// A Computer's screen: RFB bytes as base64 text over a socket React Native owns, so the session
// token never enters the web view that draws them. The server drops input until it says `human`.
import { AppState } from 'react-native'

import { ApiError } from '../../api/client'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'

import type { Server } from '../../api/servers'

/** A Bot's desktop by its conversation, or a Computer's own by its runtime. */
export type RemoteOwner = { sessionId: string } | { runtimeId: string }

export type RemoteState =
  /** `busy` and `unsupported` still watch: they say why the last `ask` gave no control. */
  | { state: 'opening' | 'watching' | 'asking' | 'human' | 'busy' | 'unsupported' }
  | {
      state: 'closed'
      /** `unavailable`: there is no screen to open. `left`: this phone closed it. */
      reason:
        | 'left'
        | 'unavailable'
        | 'failed'
        | 'denied'
        | 'too-large'
        | 'gone'
        | 'congested'
        | 'lost'
        | 'timeout'
    }
type Reason = Extract<RemoteState, { state: 'closed' }>['reason']

const CONTROL_MS = 5000
// At most 30 pointer positions a second.
const POINTER_MS = 34
const REASONS: Partial<Record<number, Reason>> = {
  1008: 'denied',
  1009: 'too-large',
  1011: 'gone',
  1013: 'congested',
}

// React Native takes headers as a third argument, which the DOM type does not have.
const Socket = () =>
  WebSocket as unknown as new (
    url: string,
    protocols: undefined,
    options: { headers: Record<string, string> },
  ) => WebSocket

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))

export function connectRemote(
  server: Server,
  owner: RemoteOwner,
  onState: (state: RemoteState) => void,
) {
  let socket: WebSocket | undefined
  let state: RemoteState['state'] = 'opening'
  // The control request on its way, and who it asked for.
  let pending: { owner: 'human' | 'agent'; timer: ReturnType<typeof setTimeout> } | undefined
  let listener: ((base64: string) => void) | undefined
  const early: string[] = []
  let sent = { at: 0, buttons: 0, x: 0, y: 0 }
  let held: Uint8Array | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const go = (next: Exclude<RemoteState['state'], 'closed'>) => {
    state = next
    onState({ state: next })
  }

  function close(reason: Reason = 'left'): void {
    if (state === 'closed') return
    state = 'closed'
    clearTimeout(timer)
    clearTimeout(pending?.timer)
    subscription.remove()
    // Closing hands the desktop back.
    socket?.close()
    onState({ state: 'closed', reason })
  }

  function put(bytes: Uint8Array): void {
    socket?.send(toBase64(bytes))
  }

  function putPointer(bytes: Uint8Array): void {
    clearTimeout(timer)
    held = undefined
    sent = {
      at: Date.now(),
      buttons: bytes[1],
      x: (bytes[2] << 8) | bytes[3],
      y: (bytes[4] << 8) | bytes[5]!,
    }
    put(bytes)
  }

  function control(owner: 'human' | 'agent'): void {
    pending = { owner, timer: setTimeout(() => close('timeout'), CONTROL_MS) }
    socket?.send(JSON.stringify({ t: 'control', owner, confirm: true }))
    go('asking')
  }

  function answer(raw: string): void {
    const { t, owner } = JSON.parse(raw) as { t?: string; owner?: string }
    const expected = pending?.owner === 'human' ? ['human', 'busy', 'unsupported'] : ['agent']

    if (!pending || t !== 'control' || !expected.includes(owner ?? '')) return close('failed')
    clearTimeout(pending.timer)
    pending = undefined
    go(owner === 'agent' ? 'watching' : (owner as 'human' | 'busy' | 'unsupported'))
  }

  async function open(): Promise<void> {
    const teamPath = `/teams/${encodeURIComponent(server.teamId)}/runtime-desktop/`
    const path =
      teamPath +
      ('runtimeId' in owner
        ? `runtime/${encodeURIComponent(owner.runtimeId)}`
        : encodeURIComponent(owner.sessionId))
    const { display } = await apiFor(server).send<{ display: number }>('POST', path)
    const token = await servers.token(server.id)

    if (state === 'closed') return
    if (!token) return close('denied')
    const next = new (Socket())(
      `${server.origin.replace(/^http/, 'ws')}${path}/${String(display)}`,
      undefined,
      { headers: { Authorization: `Bearer ${token}` } },
    )

    socket = next
    next.onmessage = ({ data }) => {
      if (state === 'closed' || typeof data !== 'string') return
      if (data.startsWith('{')) return answer(data)
      if (listener) listener(data)
      else early.push(data)
      if (state === 'opening') go('watching')
    }
    next.onclose = ({ code }) => close(REASONS[code] ?? 'lost')
  }

  const subscription = AppState.addEventListener('change', (status) => {
    if (status === 'background') close()
  })

  onState({ state: 'opening' })
  open().catch((error: unknown) =>
    close(error instanceof ApiError && error.status === 404 ? 'unavailable' : 'failed'),
  )

  return {
    /** Asks for control. Nothing to do while asking, holding it, or where it is unsupported. */
    ask(): void {
      if (state === 'watching' || state === 'busy') control('human')
    },
    release(): void {
      if (state !== 'human') return
      // The last position, with every button up.
      const at = held ?? Uint8Array.of(5, 0, sent.x >> 8, sent.x & 255, sent.y >> 8, sent.y & 255)

      if (held || sent.buttons) putPointer(at.with(1, 0))
      control('agent')
    },
    /** A pointer or key message from `rfb-input`. Dropped unless this phone holds the desktop. */
    send(bytes: Uint8Array): void {
      if (state !== 'human') return
      if (bytes[0] !== 5) return put(bytes)
      const wait = sent.at + POINTER_MS - Date.now()

      // A button going down or up is never held back: a click must not be lost.
      if (bytes[1] !== sent.buttons || wait <= 0) return putPointer(bytes)
      if (!held) timer = setTimeout(() => held && putPointer(held), wait)
      held = bytes
    },
    /** What the decoder writes itself: the handshake and requests for the picture. */
    forward(base64: string): void {
      if (state !== 'opening' && state !== 'closed') socket?.send(base64)
    },
    /** Gives the frames that came before this call first. */
    onFrame(next: (base64: string) => void): void {
      listener = next
      for (const frame of early.splice(0)) next(frame)
    },
    close: (): void => close(),
  }
}
