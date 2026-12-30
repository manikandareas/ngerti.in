import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { nativeDesktop } from './native-desktop.ts'

test('slow discovery, withdrawal and recovery never reuse a personal screen session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // AbortSignal.timeout uses its own clock. Drive the request deadline and
  // the five-second heartbeat with the same test clock.
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    const controller = new AbortController()

    setTimeout(() => controller.abort(), ms)

    return controller.signal
  })
  const advance = async (ms: number) => {
    t.mock.timers.tick(ms)
    await setImmediate()
  }
  let delay = 6500
  let polls = 0

  t.mock.method(globalThis, 'fetch', (_url: URL, init: RequestInit) => {
    polls++

    return new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('Unavailable')), { once: true })
      setTimeout(() => resolve(Response.json({ native: true, screen: true })), delay)
    })
  })
  const changed = t.mock.fn()
  const desktop = nativeDesktop(
    { controlUrl: 'http://127.0.0.1:3333', controlToken: 'disposable' },
    changed,
    'linux',
  )

  assert.ok(desktop)
  const host = desktop.screen.deps('owner', () => ({
    agents: {},
    backendUrl: 'https://unit.invalid',
  }))
  const open = () => host.instances({ method: 'desktop', sessionId: 'chat' })

  await assert.rejects(open)
  await advance(6500)
  assert.equal(desktop.ready, true)
  await open()
  assert.equal(host.status().desktops.length, 1)

  delay = 14000
  await advance(5000)
  await advance(12000)
  assert.equal(desktop.ready, false)
  assert.deepEqual(host.status().desktops, [])
  await assert.rejects(open)

  delay = 100
  await advance(5000)
  await advance(100)
  assert.equal(desktop.ready, true)
  assert.deepEqual(host.status().desktops, [])

  await advance(5000)
  assert.equal(polls, 4)
  desktop.close()
  const before = changed.mock.callCount()

  await advance(100)
  await advance(5000)
  assert.equal(polls, 4)
  assert.equal(changed.mock.callCount(), before)
  assert.equal(desktop.ready, false)
  await assert.rejects(open)
})
