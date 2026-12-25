import { readFileSync } from 'fs'
import { join } from 'path'

import { applyEvent, fromStored } from './transcript'

import type { Message, Part } from './transcript'
import type { TurnEvent } from '../../api/turn'

const NOW = Date.parse('2026-12-25T03:00:00.000Z')
const events = readFileSync(join(__dirname, '../../../test/fixtures/turn.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as TurnEvent)
const firstEnd = events.findIndex(({ type }) => type === 'atlas-stream-done')
/** `runTurn` keeps `atlas-stream-done` to itself. */
const finished = events.slice(0, firstEnd)
const broken = events.slice(firstEnd + 1, -1)
const until = (list: TurnEvent[], type: string) =>
  list.slice(0, list.findIndex((event) => event.type === type) + 1)
const apply = (list: TurnEvent[], from: Message[] = [], streamId = 'run-1') =>
  list.reduce((messages, event) => applyEvent(messages, event, streamId), from)
const reply = (...parts: Part[]): Message[] => [
  { id: 'run-1', role: 'assistant', at: 1, parts, state: 'streaming' },
]
const stored = (...parts: unknown[]) => fromStored({ id: 'm', role: 'assistant', parts }).parts

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW)
})

afterEach(() => {
  jest.restoreAllMocks()
})

test('text grows in one reply, and each start opens a new block', () => {
  const messages = apply([
    ...until(finished, 'text-start'),
    { type: 'text-delta', delta: 'Let me ' },
    { type: 'text-delta', delta: 'check.' },
    { type: 'text-end' },
    { type: 'text-start', phase: 'final_answer' },
    { type: 'text-delta', delta: 'Done.' },
  ])

  expect(messages).toEqual([
    {
      id: 'u2',
      role: 'user',
      at: NOW,
      parts: [{ type: 'text', text: 'Approved plan #522 — please proceed with plan #522.' }],
    },
    {
      id: 'run-1',
      role: 'assistant',
      at: 1766650002000,
      state: 'streaming',
      parts: [
        { type: 'text', text: 'Let me check.', phase: 'commentary' },
        { type: 'text', text: 'Done.', phase: 'final_answer' },
      ],
    },
  ])
})

test('a step shows its name, label and state, never what went in or came out', () => {
  const messages = apply(until(finished, 'tool-output-available'))

  expect(messages[1].parts.at(-1)).toEqual({
    type: 'tool',
    toolCallId: 'acp-1',
    toolName: 'local_exec',
    label: 'Inspect synthetic fixture',
    state: 'output-available',
  })
  expect(
    apply(
      [{ type: 'tool-output-error', toolCallId: 'acp-1', errorText: 'x' }],
      messages,
    )[1].parts.at(-1),
  ).toMatchObject({ state: 'output-error' })
  expect(JSON.stringify(apply(finished.slice(0, -2)))).not.toMatch(/kubectl|stdout|MongoDB/)
})

test('an approval waits after its step until that step has a result', () => {
  const waiting = apply(until(finished, 'tool-approval-request'))
  const step = { type: 'tool', toolCallId: 'tool-dangerous', toolName: 'tool' }
  const approval = {
    type: 'approval',
    id: 'openab:permission-wait-1',
    toolCallId: 'tool-dangerous',
  }

  expect(waiting[1].parts.slice(-2)).toEqual([
    { ...step, state: 'input-available' },
    { ...approval, state: 'approval-requested' },
  ])
  // The request is sent again to a reader that attaches once more.
  const again = finished.find(({ type }) => type === 'tool-approval-request')!

  expect(applyEvent(waiting, again, 'run-1')).toEqual(waiting)

  const result = { type: 'tool-output-available', toolCallId: 'tool-dangerous', output: 'done' }

  expect(applyEvent(waiting, result, 'run-1')[1].parts.slice(-2)).toEqual([
    { ...step, state: 'output-available' },
    { ...approval, state: 'approval-responded' },
  ])
})

test('the stored copy replaces the live reply, and the end closes it', () => {
  const history = [fromStored({ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] })]
  const messages = apply(finished, history)

  expect(messages.map(({ id, state }) => [id, state])).toEqual([
    ['u1', undefined],
    ['u2', undefined],
    ['run-1', undefined],
  ])
  expect(messages[2]).toEqual({
    id: 'run-1',
    role: 'assistant',
    at: Date.parse('2025-12-25T08:07:00.000Z'),
    parts: [
      { type: 'text', text: 'Let me check. ', phase: 'commentary' },
      expect.objectContaining({ toolName: 'local_exec', state: 'output-available' }),
      expect.objectContaining({ toolName: 'tool', state: 'output-available' }),
      { type: 'text', text: 'The cache is **1.2 GB**.', phase: 'final_answer' },
    ],
  })
  // A stored copy that does not meet what is on screen waits for a reload.
  expect(applyEvent(history, finished.at(-2)!)).toBe(history)
})

test('a reply that failed says why once and stops streaming', () => {
  const messages = apply(broken, [], 'run-2')

  expect(messages[1]).toEqual({
    id: 'run-2',
    role: 'assistant',
    at: expect.any(Number) as number,
    parts: [
      { type: 'text', text: 'Now running the tests.' },
      { type: 'tool', toolCallId: 'pending', toolName: 'tool', state: 'input-available' },
      { type: 'error', message: 'The agent failed before it could answer.', reason: 'error' },
    ],
  })
})

test('an error on its own opens a reply', () => {
  const user = fromStored({ id: 'u1', role: 'user', parts: [] })

  expect(
    applyEvent([user], { type: 'error', errorText: 'Provider unavailable', errorCode: 'x' }),
  ).toEqual([
    user,
    {
      id: 'reply',
      role: 'assistant',
      at: NOW,
      parts: [{ type: 'error', message: 'Provider unavailable', errorCode: 'x' }],
    },
  ])
  expect(applyEvent([user], { type: 'conversation-busy', message: 'Wait' })[1].parts).toEqual([
    { type: 'error', message: 'Wait', errorCode: 'conversation-busy' },
  ])
})

test('a turn that is replayed from its start is built again, not twice', () => {
  const live = until(finished, 'tool-approval-request')
  const once = apply(live)

  expect(apply(live, once)).toEqual(once)
})

test('a turn start keeps the sent message as it was and confirms it', () => {
  const own: Message = {
    id: 'u2',
    role: 'user',
    at: 5,
    state: 'queued',
    parts: [{ type: 'file', fileName: 'a.jpg', url: 'file:///a.jpg' }],
  }

  expect(applyEvent([own], finished[0])).toEqual([{ ...own, state: undefined }])
})

test('a second turn under a used id gets its own', () => {
  const first = apply(finished)
  const second = apply([broken[0], { type: 'text-delta', delta: 'x' }], first)

  expect(second.map(({ id }) => id)).toEqual(['u2', 'run-1', 'user-message', 'run-1:3'])
})

test('a turn the Bot starts itself opens under its own id and rebuilds on replay', () => {
  const own = [
    { type: 'atlas-autonomous-turn-start', messageId: 'auto', emittedAt: 9 },
    { type: 'text-delta', delta: 'Timer fired.' },
  ]
  const messages = apply(own)

  expect(messages).toEqual([
    {
      id: 'auto',
      role: 'assistant',
      at: 9,
      state: 'streaming',
      parts: [{ type: 'text', text: 'Timer fired.' }],
    },
  ])
  expect(apply(own, messages)).toEqual(messages)
})

test('a message sent into the reply stays in place and gets its sender later', () => {
  const data = { id: 's', text: 'Only staging' }
  const once = applyEvent(
    reply({ type: 'text', text: 'a' }),
    { type: 'data-steering', data },
    'run-1',
  )
  const metadata = { sender: { type: 'user', id: 'x', displayName: 'Vina' } }
  const twice = applyEvent(once, { type: 'data-steering', data: { ...data, metadata } }, 'run-1')

  expect(once[0].parts).toEqual([
    { type: 'text', text: 'a' },
    { type: 'steering', id: 's', text: 'Only staging' },
  ])
  expect(twice[0].parts).toEqual([
    { type: 'text', text: 'a' },
    { type: 'steering', id: 's', text: 'Only staging', author: 'Vina' },
  ])
})

test('an event with nothing to show changes nothing', () => {
  const messages = reply()

  for (const event of [
    { type: 'phase', phase: 'thinking' },
    { type: 'runtime-state', snapshot: {} },
    { type: 'reasoning-delta', delta: '' },
    { type: 'text-delta', delta: '' },
    { type: 'tool-output-available', toolCallId: 'none', output: 1 },
    { type: 'atlas-turn-start', messages: [] },
    { type: 'queued', message: 'Wait' },
    { type: 'something-new' },
  ])
    expect(applyEvent(messages, event)).toBe(messages)
})

test('a stored message keeps its sender and time', () => {
  const message = fromStored({
    id: 'm',
    role: 'user',
    parts: [{ type: 'text', text: 'Halo' }],
    createdAt: '2026-12-24T07:00:05.000Z',
    metadata: {
      version: 1,
      sender: { type: 'user', id: 'x', displayName: 'Vina' },
      source: 'ngertiin',
      sentAt: '2026-12-24T07:00:00.000Z',
    },
  })

  expect(message).toEqual({
    id: 'm',
    role: 'user',
    from: 'user',
    sender: { id: 'x', name: 'Vina' },
    at: Date.parse('2026-12-24T07:00:00.000Z'),
    parts: [{ type: 'text', text: 'Halo' }],
  })
})

test('a stored message keeps what it answers, and a Bot is known by its conversation', () => {
  const message = fromStored({
    id: 'm',
    role: 'user',
    parts: [],
    metadata: {
      version: 1,
      sender: { type: 'agent', id: 'token', displayName: 'Mochi' },
      source: 'agent.thread',
      sourceSessionId: 'bot',
      sentAt: '2026-12-24T07:00:00.000Z',
      replyTo: { id: 'p', authorName: 'Vina', text: 'Sudah?' },
      requestId: 'question',
    },
  })

  expect(message).toMatchObject({
    from: 'agent',
    sender: { id: 'bot', name: 'Mochi' },
    reply: { id: 'p', author: 'Vina', text: 'Sudah?' },
    requestId: 'question',
  })
})

test('files come one by one, whichever way they were stored', () => {
  const files = [
    { fileName: 'a.pdf', size: 3, status: 'ready' },
    { fileName: 'b.png', size: 4 },
  ]
  const upload = { type: 'transfer-upload', groupId: 'g', status: 'ready', files }
  const shown = [
    { type: 'file', fileName: 'a.pdf', size: 3, groupId: 'g' },
    { type: 'file', fileName: 'b.png', size: 4, groupId: 'g' },
  ]

  expect(stored(upload)).toEqual(shown)
  expect(stored({ type: 'data-attachment', data: upload })).toEqual(shown)
  expect(stored({ type: 'transfer-download', groupId: 'g' })).toEqual([
    { type: 'file', groupId: 'g' },
  ])
  expect(
    stored(
      { type: 'image', mediaType: 'image/png', url: 'https://x/a.png', fileName: 'a.png' },
      { type: 'local-file', path: '/Users/someone/notes/plan.md' },
    ),
  ).toEqual([
    { type: 'file', fileName: 'a.png', mediaType: 'image/png', url: 'https://x/a.png' },
    { type: 'file', fileName: 'plan.md' },
  ])
})

test('internal parts are left out; one the app does not know is marked without its content', () => {
  expect(
    stored(
      { type: 'step-start' },
      { type: 'memory-provenance', labels: { a: 'private' } },
      { type: 'text', text: '' },
      { type: 'reasoning', text: 'Hm' },
      { type: 'hologram', data: 'private' },
      null,
    ),
  ).toEqual([{ type: 'reasoning', text: 'Hm' }, { type: 'unknown' }, { type: 'unknown' }])
})

test('a label is one short line, taken from what the Bot wrote as a label', () => {
  const label = (input: unknown, name = 'Bash') => {
    const [part] = stored({
      type: `tool-${name}`,
      toolCallId: 'c',
      state: 'input-available',
      input,
    })

    return part.type === 'tool' ? part.label : null
  }

  expect(label({ command: 'rm -rf /', description: ' Clear\nthe  cache ' })).toBe('Clear the cache')
  expect(label({ command: 'rm -rf /' })).toBeUndefined()
  expect(label({ question: 'a'.repeat(200) }, 'request_user_decision')).toHaveLength(96)
  // To any other tool a question is what it searches for.
  expect(label({ question: 'gaji Vina' }, 'ask')).toBeUndefined()
  expect(label({ description: 'Read /Users/vina/gaji.xlsx' })).toBeUndefined()
  expect(label({ description: 'Edit src/pay/gaji.ts' })).toBeUndefined()
  expect(label({ description: 'Open https://a.b/c?q=gaji' })).toBeUndefined()
  expect(label({ description: 'Check input/output speed' })).toBe('Check input/output speed')
  expect(stored({ type: 'tool-rm -rf /tmp/cache', toolCallId: 'c', state: 'odd' })).toEqual([
    { type: 'tool', toolCallId: 'c', toolName: 'tool', state: 'input-available' },
  ])
})
