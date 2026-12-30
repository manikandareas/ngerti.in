import { computerRows } from './computers'

import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { AgentDevice } from '../../../../web/src/api/device-types'

jest.mock('../../api/hooks', () => ({}))
jest.mock('./query', () => ({}))

const device = (deviceId: string, extra: object = {}) =>
  ({ deviceId, label: deviceId, platform: 'linux', access: 'owner', ...extra }) as AgentDevice
const task = (id: string, extra: object = {}) =>
  ({
    sessionId: id,
    title: id,
    runtimeId: 'local_u_box',
    workspace: { projectId: 'p', path: '/a' },
    activeRun: { streamId: 's', startedAt: null },
    ...extra,
  }) as unknown as AgentConversation

test('a Mac is never woken, a sleeping Box is, by whoever manages it', () => {
  const asleep = { box: { state: 'paused' } }
  const [mac, box, used] = computerRows(
    [
      device('mac', { platform: 'darwin', online: false }),
      device('box', asleep),
      device('used', { ...asleep, access: 'use' }),
    ],
    [],
  )

  expect(mac).toMatchObject({ kind: 'mac', awake: false, canWake: false })
  expect(box).toMatchObject({ kind: 'box', awake: false, canWake: true })
  expect(used.canWake).toBe(false)
})

test('the screen shows only for a reported desktop that access allows', () => {
  const desktop = { desktopRuntimeId: 'local_u_box', online: true }
  const rows = computerRows(
    [device('a', desktop), device('b', { ...desktop, access: 'use' }), device('c')],
    [],
  )

  expect(rows.map((row) => row.screen)).toEqual([
    { runtimeId: 'local_u_box' },
    undefined,
    undefined,
  ])
})

test('only the owner can open a bridge screen and a bridge offers no local Bot', () => {
  const bridge = { mode: 'bridge', desktopRuntimeId: 'local_u_bridge', online: true }
  const [owner, manager] = computerRows(
    [device('bridge', bridge), device('other', { ...bridge, access: 'manage' })],
    [],
    [
      {
        id: 'local_u_bridge',
        label: 'Codex',
        provider: 'codex',
        status: 'active',
        local: { deviceId: 'bridge', signedIn: true },
      },
    ],
  )

  expect(owner.screen).toEqual({ runtimeId: 'local_u_bridge' })
  expect(owner.runtimes).toEqual([])
  expect(manager.screen).toBeUndefined()
})

test('usage, runtimes and running Tasks', () => {
  const [row] = computerRows(
    [
      device('box', {
        box: { state: 'running' },
        metricsStatus: 'live',
        metrics: { cpuPercent: 25, memory: { used: 1, total: 4 } },
      }),
    ],
    [task('one'), task('idle', { activeRun: undefined }), task('chat', { workspace: undefined })],
    [
      {
        id: 'local_u_box',
        label: 'Claude',
        provider: 'claude-code',
        status: 'active',
        local: { deviceId: 'box', signedIn: false },
      },
      { id: 'other', label: 'Other', provider: 'codex', status: 'active' },
    ],
  )

  expect(row).toMatchObject({ cpu: 0.25, memory: 0.25, tasks: 1 })
  expect(row.runtimes).toEqual([
    { id: 'local_u_box', name: 'Claude', provider: 'claude-code', signIn: 'signedOut' },
  ])
})
