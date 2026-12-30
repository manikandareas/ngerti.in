import assert from 'node:assert/strict'
import test from 'node:test'

import { personalScreen } from './native-screen.ts'

import type { SocketEvent, SocketLike } from './tunnel-streams.ts'

function fixture() {
  let ready = true
  let now = 0
  const sockets: (SocketLike & { sent: string[] })[] = []

  function attach() {
    const events: Array<(event: SocketEvent) => void> = []
    const sent: string[] = []
    const socket = {
      readyState: 1,
      sent,
      send: (data: string) => sent.push(data),
      addEventListener: (type: string, listener: (event: SocketEvent) => void) => {
        if (type === 'close') events.push(listener)
      },
      close(code = 1000) {
        if (socket.readyState !== 1) return
        socket.readyState = 3
        events.forEach((listener) => listener({ code }))
      },
    }
    sockets.push(socket)
    return socket
  }
  const screen = personalScreen(
    attach,
    () => ready,
    () => {},
    () => now,
  )
  const host = screen.deps('owner', () => ({ agents: {}, backendUrl: 'https://unit.invalid' }))
  const open = (sessionId: string) => host.instances({ method: 'desktop', sessionId })
  const viewer = (viewer = 'owner', sessionId = 'chat') => {
    const socket = host.connectVnc()
    socket.send(JSON.stringify({ t: 'open', display: 0, sessionId, viewer }))
    return sockets.at(-1)!
  }
  return {
    host,
    screen,
    open,
    viewer,
    revoke: () => {
      ready = false
    },
    expire: () => {
      now += 181000
    },
  }
}

test('a personal screen has one session and every viewer must be the account owner', async () => {
  const { host, screen, open, viewer, expire } = fixture()
  assert.equal(viewer().readyState, 3)
  assert.deepEqual(await open('chat'), { display: 0 })
  assert.equal(viewer('guest').sent.length, 0)
  assert.equal(viewer('owner', 'other').sent.length, 0)
  const first = viewer()
  const second = viewer()
  assert.equal(first.sent.length, 1)
  expire()
  await assert.rejects(open('other'))
  first.close()
  assert.equal(second.readyState, 1)
  second.close()
  expire()
  assert.deepEqual(host.status().desktops, [])
  await open('other')
  screen.invalidate()
})

test('local stop, denial and capability withdrawal discard the display', async () => {
  const { host, open, viewer, revoke } = fixture()
  await open('chat')
  viewer().close(4498)
  assert.equal(viewer().readyState, 3)
  await open('chat')
  const first = viewer()
  viewer().close(4499)
  assert.equal(first.readyState, 3)
  assert.deepEqual(host.status().desktops, [])
  revoke()
  await assert.rejects(open('chat'))
  assert.equal(host.status().desktopOpen, false)
})
