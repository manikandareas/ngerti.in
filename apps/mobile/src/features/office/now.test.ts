import { nowRows } from './now'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'

const now = Date.parse('2026-01-05T08:00:00Z')
const row = (id: string, extra: object) =>
  ({ sessionId: id, title: id, firstMessage: '', ...extra }) as unknown as AgentConversation
const run = (id: string, extra: object = {}) =>
  row(id, {
    activeRun: { streamId: 's', startedAt: new Date(now - 5_000).toISOString() },
    ...extra,
  })
const ready = { taskMode: 'code', isOwner: true, activitySeq: 2, readSeq: 1 }
const routine = (id: string, inMinutes: number, extra: object = {}) =>
  ({
    id,
    name: id,
    enabled: true,
    nextRunAt: new Date(now + inMinutes * 60_000).toISOString(),
    ...extra,
  }) as AgentTrigger

test('runs, then what is ready to read, then the next Routine', () => {
  const list = nowRows(
    [row('done', ready), run('task', { parentSessionId: 'mochi' }), row('mochi', { avatar: 'a' })],
    [
      routine('late', 90),
      routine('soon', 10, { targetSessionId: 'mochi' }),
      routine('off', 1, { enabled: false }),
    ],
    now,
  )

  expect(list).toMatchObject([
    { kind: 'run', sessionId: 'task', bot: 'mochi', startedAt: now - 5_000 },
    { kind: 'review', sessionId: 'done' },
    { kind: 'routine', title: 'soon', bot: 'mochi' },
  ])
})

test('a command awaiting permission is not described as running', () => {
  const state = { phase: 'waiting_for_input', tools: [{ kind: 'execute' }] }

  expect(nowRows([run('s', { runtimeState: state })], [], now)).toMatchObject([
    { kind: 'run', note: 'Waiting for your decision' },
  ])
})

test('an unread failure needs attention but is not ready for review', () => {
  expect(
    nowRows(
      [
        row('checkout', { ...ready, workspace: { state: 'failed' } }),
        row('turn', { ...ready, runtimeState: { state: 'interrupted' } }),
      ],
      [],
      now,
    ).map((item) => item.kind),
  ).toEqual(['failed', 'failed'])
})

test('three rows at most', () => {
  expect(nowRows([run('a'), run('b'), run('c'), run('d')], [routine('r', 1)], now)).toHaveLength(3)
})

test('what was read, set aside or still runs is not ready', () => {
  const later = new Date(now + 1_000).toISOString()

  expect(
    nowRows(
      [
        row('read', { ...ready, readSeq: 2 }),
        row('snoozed', { ...ready, projectOrganization: { snoozedUntil: later } }),
        row('settled', { ...ready, projectOrganization: { settledAt: later } }),
        row('archived', { ...ready, archivedAt: later }),
      ],
      [],
      now,
    ),
  ).toEqual([])
})
