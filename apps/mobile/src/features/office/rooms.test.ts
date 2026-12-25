import { deviceOf, ELSEWHERE, rooms } from './rooms'

import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { AgentDevice } from '../../../../web/src/api/device-types'

const mac = { deviceId: 'mac', label: 'MacBook', platform: 'darwin', online: true } as AgentDevice
const box = (state: string, access = 'owner') =>
  ({ deviceId: 'box', label: 'Box', platform: 'linux', access, box: { state } }) as AgentDevice
let minute = 0
const bot = (id: string, extra: object = {}) =>
  ({
    sessionId: id,
    title: id,
    avatar: 'pixel',
    runtimeId: 'local_u1_mac',
    lastActiveAt: new Date(--minute * 60_000).toISOString(),
    ...extra,
  }) as unknown as AgentConversation
const running = { activeRun: { streamId: 's', startedAt: null } }
const none = new Set<string>()

test.each([
  ['local_u1_mac', 'mac'],
  ['local_u1_mac_codex', 'mac'],
  ['local_u1_mac_codex_0b0f6c1e-1111-4111-8111-111111111111', 'mac'],
  ['local_u1', undefined],
  ['local_u1_mac_a_b_c', undefined],
  ['box_1', undefined],
  [undefined, undefined],
])('%s is on %s', (runtime, device) => expect(deviceOf(runtime)).toBe(device))

test('who works comes first, then who asks, then who was last active', () => {
  const [room] = rooms(
    [mac],
    [bot('recent'), bot('older'), bot('asks'), bot('works', running)],
    new Set(['asks']),
  )

  expect(room.bots.map(({ id, state }) => [id, state])).toEqual([
    ['works', 'working'],
    ['asks', 'asks'],
    ['recent', 'idle'],
  ])
  expect([room.total, room.working]).toEqual([4, 1])
})

test("a Bot works while its Task does, and asks while its chat's question waits", () => {
  const task = bot('task', { avatar: undefined, parentSessionId: 'mochi', ...running })
  const chat = bot('chat', {
    avatar: undefined,
    kind: 'channel',
    faces: [{ id: 'mochi', agent: {} }],
  })
  const state = (asking: Set<string>) => rooms([mac], [bot('mochi'), task, chat], asking)[0].bots

  expect(state(none)).toMatchObject([{ id: 'mochi', state: 'working' }])
  expect(state(new Set(['chat']))).toMatchObject([{ id: 'mochi', state: 'asks' }])
})

test('groups and archived Bots have no desk', () => {
  const rows = [
    bot('group', { kind: 'channel', group: true }),
    bot('old', { archivedAt: new Date().toISOString() }),
  ]

  expect(rooms([mac], rows, none)).toMatchObject([{ bots: [], total: 0 }])
})

test('only a Box that sleeps can be woken, by whoever manages it', () => {
  const of = (device: AgentDevice) => {
    const [{ power, canWake }] = rooms([device], [], none)

    return [power, canWake]
  }

  expect(of(box('paused'))).toEqual(['off', true])
  expect(of(box('error'))).toEqual(['off', true])
  expect(of(box('paused', 'use'))).toEqual(['off', false])
  expect(of(box('connecting'))).toEqual(['waking', false])
  expect(of(box('running'))).toEqual(['on', false])
  expect(of({ ...mac, online: false })).toEqual(['off', false])
})

test('a Bot without a computer here sits in a last room', () => {
  const list = rooms([mac], [bot('lost', { runtimeId: 'local_u2_other' }), bot('home')], none)

  expect(list.map(({ id, bots }) => [id, bots.map((b) => b.id)])).toEqual([
    ['mac', ['home']],
    [ELSEWHERE, ['lost']],
  ])
})
