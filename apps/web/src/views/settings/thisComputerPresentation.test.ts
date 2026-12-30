import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BOX_BADGE } from './boxPresentation.ts'
import { computerBadge, MODES } from './thisComputerPresentation.ts'

import type { MachineState } from './boxPresentation.ts'

const connections = [undefined, 'online', 'reconnecting', 'superseded', 'revoked'] as const

test('desktop choices keep their mode IDs and only refer to a Mac on macOS', async (t) => {
  assert.deepEqual(
    MODES.map(({ id, title }) => [id, title]),
    [
      ['client_only', 'Use a remote computer'],
      ['device_bridge', 'Allow control of this computer'],
      ['full_local_runtime', 'Run Bots on this computer'],
    ],
  )
  for (const mode of MODES) assert.doesNotMatch(mode.description, /\bMac\b/)

  t.mock.module('../../lib/platform.ts', { namedExports: { isMac: true } })
  const mac: typeof import('./thisComputerPresentation.ts') = await import(
    new URL('./thisComputerPresentation.ts?mac', import.meta.url).href
  )

  assert.deepEqual(
    mac.MODES.map(({ id, title }) => [id, title]),
    [
      ['client_only', 'Use a remote computer'],
      ['device_bridge', 'Allow control of this Mac'],
      ['full_local_runtime', 'Run Bots on this Mac'],
    ],
  )
  for (const mode of mac.MODES) assert.match(mode.description, /\bMac\b/)
})

test('a computer says Running exactly when its picture runs', () => {
  for (const state of Object.keys(BOX_BADGE) as MachineState[])
    for (const connection of connections)
      assert.equal(
        computerBadge(state, connection).tone === 'online',
        state === 'running',
        `${state} with ${connection}`,
      )
})

test("this computer's card says why it is down, never a bare Offline", () => {
  assert.deepEqual(computerBadge('stopped', 'reconnecting'), {
    label: 'Reconnecting…',
    tone: 'pending',
  })
  assert.deepEqual(computerBadge('stopped', 'superseded'), {
    label: 'In use by another app',
    tone: 'off',
  })
  assert.deepEqual(computerBadge('stopped', 'revoked'), { label: 'Access removed', tone: 'error' })
  // Its app connected before the backend saw it: the card waits for the backend, as its picture does.
  assert.deepEqual(computerBadge('stopped', 'online'), BOX_BADGE.stopped)
  // Another computer, or before the app has said: the backend's view stands.
  assert.deepEqual(computerBadge('running'), BOX_BADGE.running)
  assert.deepEqual(computerBadge('stopped'), BOX_BADGE.stopped)
})
