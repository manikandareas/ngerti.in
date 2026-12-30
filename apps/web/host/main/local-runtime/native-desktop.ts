import { personalScreen } from './native-screen.ts'

import type { SocketLike } from './tunnel-streams.ts'

type Control = { controlUrl?: string; controlToken?: string }
type Availability = { native: boolean; screen: boolean }

/** Only the stdin-bound desktop child ever has the proof for this socket.
 * A CLI, Box or renderer cannot connect a personal desktop to its own tunnel. */
export function nativeDesktop(
  control: Control | null,
  changed: () => void,
  platform = process.platform,
) {
  if (platform === 'darwin' || !control?.controlUrl || !control.controlToken) return
  const token = control.controlToken
  const origin = new URL(control.controlUrl)

  if (
    origin.protocol !== 'http:' ||
    origin.hostname !== '127.0.0.1' ||
    !origin.port ||
    origin.username ||
    origin.password
  )
    throw new Error('Invalid desktop control origin.')
  let state: Availability = { native: false, screen: false }
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false

  async function refresh() {
    const result = await fetch(new URL('/_desktop/native-status', origin), {
      headers: { 'x-ngertiin-child': token },
      redirect: 'error',
      // Allow the native worker its bounded eight-second discovery window
      // and time to reap it. The emergency stop uses a separate channel.
      signal: AbortSignal.timeout(10_000),
    })
      .then(async (response) =>
        response.ok ? ((await response.json()) as Partial<Availability>) : null,
      )
      .catch(() => null)

    if (closed) return
    const next = { native: result?.native === true, screen: result?.screen === true }

    if (next.native !== state.native || next.screen !== state.screen) {
      state = next
      if (!next.screen) screen.invalidate()
      changed()
    }
    timer = setTimeout(() => void refresh(), 5000)
    timer.unref()
  }
  function socket(endpoint: string): SocketLike {
    const url = new URL(endpoint, origin)

    url.protocol = 'ws:'

    return new WebSocket(url, ['ngertiin.control.v1', `ngertiin.child.${token}`])
  }
  const screen = personalScreen(
    () => socket('/_desktop/native-screen'),
    () => state.screen && !closed,
    changed,
  )

  void refresh()

  return {
    screen,
    get ready() {
      return state.native
    },
    connectCua: () => (state.native ? socket('/_desktop/native-control') : null),
    close: () => {
      closed = true
      clearTimeout(timer)
      screen.invalidate()
      state = { native: false, screen: false }
    },
  }
}
