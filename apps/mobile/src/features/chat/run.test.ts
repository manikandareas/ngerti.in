import { channelRuns, taskRun } from './run'

import type { Turn } from './turns'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { RuntimeExecution } from '../../../../web/src/lib/runtimeExecution'

jest.mock('../../copy', () => ({ copy: () => ({ activity: {} }) }))

const NOW = '2026-12-25T03:00:00.000Z'
const state = (more: Partial<RuntimeExecution> = {}): RuntimeExecution => ({
  state: 'active',
  schemaVersion: 2,
  phase: 'running',
  actions: { send: false, cancel: true, steer: true },
  channelIds: ['group'],
  tools: [
    { id: '1', kind: 'execute', status: 'completed', title: 'rm -rf /Users/vina' },
    { id: '2', kind: 'read', status: 'failed', title: '/etc/passwd' },
    {
      id: '3',
      kind: 'execute',
      status: 'in_progress',
      title: 'psql -c "select gaji"',
      terminal: { terminalId: 't', command: 'psql', output: 'rahasia', status: 'running' },
    },
  ],
  ...more,
})
const row = (sessionId: string, more: Partial<AgentConversation> = {}) =>
  ({
    sessionId,
    title: sessionId,
    activeRun: { streamId: `run-${sessionId}`, startedAt: NOW },
    runtimeState: state(),
    ...more,
  }) as AgentConversation
const agents = ['mochi', 'oto'].map((id) => ({ id, name: id, face: { avatar: id } }))
const rows = (...list: AgentConversation[]) => new Map(list.map((one) => [one.sessionId, one]))
const question = (channelId?: string) => ({
  id: 'q',
  category: 'choice',
  question: 'Yang mana?',
  channelId,
  askedAt: NOW,
  status: 'open' as const,
})

test('a group shows every Bot whose turn answers it, and no other', () => {
  const runs = channelRuns(
    { id: 'group', agents },
    rows(row('mochi'), row('oto', { runtimeState: state({ channelIds: ['other'] }) })),
  )

  expect(runs).toEqual([
    {
      sessionId: 'mochi',
      name: 'mochi',
      face: { avatar: 'mochi' },
      startedAt: Date.parse(NOW),
      steps: [
        { id: '1', kind: 'execute', state: 'done' },
        { id: '2', kind: 'read', state: 'failed' },
        { id: '3', kind: 'execute', state: 'running' },
      ],
      asks: false,
      canStop: true,
      canSteer: true,
    },
  ])
  expect(JSON.stringify(runs)).not.toMatch(/rm -rf|passwd|gaji|psql|rahasia/)
})

test('a chat with one Bot shows whatever it works on', () => {
  const [mochi] = agents
  const at = (runtimeState?: RuntimeExecution, activeRun: AgentConversation['activeRun'] = null) =>
    channelRuns(
      { id: 'dm', bot: 'mochi', agents: [mochi] },
      rows(row('mochi', { runtimeState, activeRun })),
    )

  expect(at(state({ channelIds: [] }))).toHaveLength(1)
  expect(at(state({ state: 'idle' }))).toEqual([])
  expect(at(state({ phase: 'resume_disconnected' }))).toEqual([])
  // The run store counts in milliseconds.
  expect(at(undefined, { streamId: 'r', startedAt: '1766650000000' })[0].startedAt).toBe(
    1766650000000,
  )
  // Someone else's Bot is not in the list, so nothing is known of it.
  expect(channelRuns({ id: 'dm', bot: 'mochi', agents: [mochi] }, rows())).toEqual([])
})

test('a command that waits for a person is asked, not a step that runs', () => {
  const waits = state({
    requests: [{ waitId: 'w', kind: 'agent-permission', ref: '3', createdAt: 1 }],
  })
  const [run] = channelRuns({ id: 'group', agents }, rows(row('mochi', { runtimeState: waits })))

  expect(run.asks).toBe(true)
  expect(run.steps.map(({ id }) => id)).toEqual(['1', '2'])
})

test('a question counts in the chat where it was asked', () => {
  const asks = (chat: { id: string; bot?: string }, channelId?: string) =>
    channelRuns(
      { ...chat, agents },
      rows(row('mochi', { inputRequests: [question(channelId)] })),
    )[0].asks

  expect(asks({ id: 'group' }, 'group')).toBe(true)
  expect(asks({ id: 'group' }, 'elsewhere')).toBe(false)
  expect(asks({ id: 'dm', bot: 'mochi' })).toBe(true)
})

test('who may only read cannot stop or steer', () => {
  const [run] = channelRuns({ id: 'group', agents }, rows(row('mochi', { readOnly: true })))

  expect(run).toMatchObject({ canStop: false, canSteer: false })
})

const turn = (more: Partial<Turn> = {}): Turn => ({
  streamId: 'run-task',
  ended: false,
  messages: [
    { id: 'u', role: 'user', at: 1, parts: [] },
    {
      id: 'run-task',
      role: 'assistant',
      at: 2,
      parts: [
        {
          type: 'tool',
          toolCallId: 'a',
          toolName: 'Bash',
          label: 'Hitung baris',
          state: 'output-available',
        },
        { type: 'tool', toolCallId: 'b', toolName: 'Bash', state: 'input-available' },
      ],
    },
  ],
  ...more,
})
const [who] = agents

test('a Task shows the reply it follows, and what the server knows until then', () => {
  expect(taskRun(row('task'), who, turn())).toEqual({
    sessionId: 'task',
    name: 'mochi',
    face: { avatar: 'mochi' },
    startedAt: Date.parse(NOW),
    steps: [
      { id: 'a', kind: 'execute', label: 'Hitung baris', state: 'done' },
      { id: 'b', kind: 'execute', state: 'running' },
    ],
    asks: false,
    canStop: true,
    canSteer: true,
  })
  expect(taskRun(row('task'), who)?.steps).toHaveLength(3)
  expect(taskRun(row('task', { activeRun: null, runtimeState: undefined }), who)).toBeUndefined()
})

test('a reply that ended here is over before the list says so, unless another began', () => {
  const ended = turn({ ended: true })

  expect(taskRun(row('task'), who, ended)).toBeUndefined()
  const next = row('task', { activeRun: { streamId: 'next', startedAt: NOW } })

  // The steps of the last reply are not those of this one.
  expect(taskRun(next, who, ended)?.steps).toHaveLength(3)
})

test('the live state of a reply decides whether it asks and can be steered', () => {
  const live = turn({
    runtime: state({
      actions: { send: false, cancel: true, steer: false },
      requests: [{ waitId: 'w', kind: 'agent-permission', ref: 'b', createdAt: 1 }],
    }),
  })

  expect(taskRun(row('task'), who, live)).toMatchObject({
    asks: true,
    canSteer: false,
    steps: [{ id: 'a' }],
  })
  // A reply this phone began is stopped by its id, whatever the list knows.
  expect(
    taskRun(row('task', { activeRun: null, runtimeState: undefined }), who, turn()),
  ).toMatchObject({ startedAt: undefined, canStop: true, canSteer: false })
})
