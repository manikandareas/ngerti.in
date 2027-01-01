import assert from 'node:assert/strict'
import test from 'node:test'

import { connectSessionDesktop, DesktopRefusal, keepDesktopConnected } from './desktopConnection.ts'

import type { DesktopPhase } from './desktopConnection.ts'

// Run with: cd apps/web && node --experimental-strip-types --test src/lib/desktopConnection.test.ts

/** Timers that run when told, and a clock that moves when told. */
function fakeTimers() {
  let now = 0
  const pending: { run: () => void; at: number }[] = []

  return {
    timers: {
      set: (run: () => void, ms: number) => pending.push({ run, at: now + ms }),
      clear: () => {
        pending.length = 0
      },
      now: () => now,
    },
    advance: (ms: number) => {
      now += ms
    },
    /** Runs the next scheduled reconnect; false when none is waiting. */
    fire: () => {
      const next = pending.shift()

      next?.run()

      return Boolean(next)
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A desktop whose connections the test opens and drops. */
function harness(mint: () => Promise<string>) {
  const clock = fakeTimers()
  const phases: DesktopPhase['kind'][] = []
  const links: string[] = []
  let events: { opened: () => void; closed: (stop?: DesktopRefusal) => void } | undefined
  let detached = 0
  const connection = keepDesktopConnected({
    mint,
    attach: (link, on) => {
      links.push(link)
      events = on

      return () => {
        detached++
      }
    },
    onPhase: (phase) => phases.push(phase.kind),
    timers: clock.timers,
  })

  return {
    ...clock,
    connection,
    phases,
    links,
    detached: () => detached,
    open: () => events?.opened(),
    drop: (stop?: DesktopRefusal) => events?.closed(stop),
  }
}

test('a personal screen stops before or after its first picture until an explicit retry', async () => {
  const screen = harness(async () => 'personal')

  await settle()
  const closed = new DesktopRefusal('closed', 'Disconnected')

  for (const opened of [false, true]) {
    if (opened) screen.open()
    screen.drop(closed)
    screen.drop()
    await settle()
    assert.equal(screen.phases.at(-1), 'stopped')
    assert.equal(screen.fire(), false)
    screen.connection.restart()
    await settle()
    assert.equal(screen.phases.at(-1), 'connecting')
  }
  assert.equal(screen.detached(), 2)
  assert.equal(screen.links.length, 3)
  screen.connection.stop()
})

test('a manual retry reopens only a personal screen and refuses a different display', async () => {
  for (const display of [0, 1]) {
    let requests = 0
    let attached = 0
    let detached = 0
    const phases: DesktopPhase[] = []
    const detach = () => {
      detached++
    }
    const session = connectSessionDesktop({
      display,
      reopen: async () => ({ display: ++requests === 1 ? 0 : 1 }),
      attach: (_link, { closed }) => {
        attached++
        closed(new DesktopRefusal('closed', 'Disconnected'))

        return detach
      },
      onPhase: (phase) => phases.push(phase),
    })

    await settle()
    assert.equal(requests, 0)
    session.restart()
    await settle()
    assert.equal(attached, 2)
    assert.equal(requests, display === 0 ? 1 : 0)
    session.restart()
    await settle()
    assert.equal(attached, display === 0 ? 2 : 3)
    assert.equal(requests, display === 0 ? 2 : 0)
    const last = phases.at(-1)

    assert.equal(last?.kind, 'stopped')
    assert.equal(last.reason, display === 0 ? 'offline' : 'closed')
    session.stop()
    assert.equal(detached, attached)
  }
})

test('an expired link is never reused: every reconnect mints a new one', async () => {
  let minted = 0
  const desktop = harness(async () => `link-${String(++minted)}`)

  await settle()
  desktop.open()
  desktop.advance(60_000)
  // The viewer's link has expired and its page says so: the view drops it.
  desktop.drop()
  await settle()
  assert.equal(desktop.detached(), 1)
  assert.ok(desktop.fire())
  await settle()
  desktop.open()
  assert.deepEqual(desktop.links, ['link-1', 'link-2'])
  assert.deepEqual(desktop.phases, ['connecting', 'connected', 'reconnecting', 'connected'])
})

test('a dropped socket reconnects with backoff, and a stable connection resets it', async () => {
  const desktop = harness(async () => 'link')

  await settle()
  for (let i = 0; i < 3; i++) {
    desktop.drop()
    assert.ok(desktop.fire())
    await settle()
  }
  assert.equal(desktop.links.length, 4)
  desktop.open()
  desktop.advance(30_000)
  desktop.drop()
  assert.equal(desktop.phases.at(-1), 'reconnecting')
})

test('the backend refusing the desktop stops without retrying', async () => {
  const desktop = harness(async () => {
    throw new DesktopRefusal('offline', 'Box is offline.')
  })

  await settle()
  assert.deepEqual(desktop.phases, ['connecting', 'stopped'])
  assert.equal(desktop.fire(), false)
  assert.equal(desktop.links.length, 0)
})

test('a desktop that never answers stops after a few tries instead of looping', async () => {
  const desktop = harness(async () => {
    throw new Error('network down')
  })

  await settle()
  while (desktop.fire()) await settle()
  assert.equal(desktop.phases.at(-1), 'stopped')
  assert.equal(desktop.phases.filter((phase) => phase === 'reconnecting').length, 6)
  // Trying again starts over.
  desktop.connection.restart()
  assert.equal(desktop.phases.at(-1), 'connecting')
})
