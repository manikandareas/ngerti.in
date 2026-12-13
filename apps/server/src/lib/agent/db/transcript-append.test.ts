import { expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'
import { uiMessagesToTranscript } from '@/routes/agent/transcript'

import { appendTranscriptMessages, recoveredDeliveryParts } from './transcript'

type Doc = {
  sessionId: string
  userId: string
  index: number
  messageId: string
  role: 'user' | 'assistant'
  parts: unknown[]
}
type Upsert = { updateOne: { filter: { index: number }; update: { $set: Partial<Doc> } } }

const SESSION = 'session'
const OWNER = 'owner'
const doc = (index: number, messageId: string, role: Doc['role'], parts: unknown[]): Doc => ({
  sessionId: SESSION,
  userId: OWNER,
  index,
  messageId,
  role,
  parts,
})
// What the model-facing history converter cannot represent: an attachment-only
// message, and the steering receipt inside an assistant reply.
const store: Doc[] = [
  doc(0, 'photo', 'user', [
    { type: 'transfer-upload', groupId: 'a'.repeat(24), status: 'ready', files: [] },
  ]),
  doc(1, 'reply', 'assistant', [
    { type: 'text', text: 'working on it' },
    { type: 'data-steering', data: { id: 'steer-1', text: 'also check the logs' } },
    { type: 'text', text: 'done' },
  ]),
]
const before = JSON.stringify(store)
const recorded: Record<string, unknown>[] = []

useDb({
  db: () => ({
    collection: () => ({
      // Only targeted reads: a long session holds tens of thousands of messages.
      find: (filter: { messageId?: { $in: string[] }; 'parts.toolCallId'?: { $in: string[] } }) => {
        const ids = filter.messageId?.$in
        const calls = filter['parts.toolCallId']?.$in

        if (!ids && !calls) throw new Error('an append read the whole transcript')
        const found = store.filter((d) =>
          ids
            ? ids.includes(d.messageId)
            : d.parts.some((part) =>
                calls!.includes((part as { toolCallId?: string }).toolCallId!),
              ),
        )

        return { toArray: () => Promise.resolve(found.map((d) => ({ ...d }))) }
      },
      findOne: () =>
        Promise.resolve(store.reduce<Doc | null>((a, d) => (a && a.index > d.index ? a : d), null)),
      countDocuments: () => Promise.resolve(store.length),
      updateOne: (_filter: unknown, update: { $set?: Record<string, unknown> }) => {
        if (update.$set) recorded.push(update.$set)

        return Promise.resolve({ upsertedCount: 0 })
      },
      deleteMany: () => Promise.reject(new Error('a turn must not delete stored messages')),
      bulkWrite: (ops: Upsert[]) => {
        for (const { updateOne } of ops) {
          const at = store.findIndex((d) => d.index === updateOne.filter.index)

          if (at >= 0) throw new Error(`a turn rewrote stored index ${String(at)}`)
          store.push({ ...doc(updateOne.filter.index, '', 'user', []), ...updateOne.update.$set })
        }

        return Promise.resolve({})
      },
    }),
  }),
})

/** One agent.thread or trigger turn: history rebuilt the lossy way, plus what it adds. */
async function turn(user: string, reply: string) {
  const history = store
    .map(persistedMessageToUiMessage)
    .filter((message) => message !== null)
    .map(({ id, role, parts }) => ({ id, role: role as Doc['role'], parts: parts as unknown[] }))
  const asked = [
    ...history,
    { id: user, role: 'user' as const, parts: [{ type: 'text', text: user }] },
  ]
  const sync = (messages: typeof asked) =>
    appendTranscriptMessages({
      sessionId: SESSION,
      userId: OWNER,
      title: '',
      firstMessage: 'first',
      messages,
      preserveTitle: true,
    })

  await sync(asked)

  return await sync([
    ...asked,
    { id: reply, role: 'assistant', parts: [{ type: 'text', text: reply }] },
  ])
}

test('agent and trigger turns keep stored messages their history cannot represent', async () => {
  // The rebuilt history really is lossy: the photo is gone, the receipt stripped.
  expect(store.map(persistedMessageToUiMessage).map((m) => m?.parts.length ?? 0)).toEqual([0, 2])

  expect((await turn('agent-thread', 'agent-reply')).count).toBe(4)
  expect((await turn('trigger', 'trigger-reply')).count).toBe(6)

  expect(JSON.stringify(store.slice(0, 2))).toBe(before)
  expect(store.map((d) => [d.index, d.messageId])).toEqual([
    [0, 'photo'],
    [1, 'reply'],
    [2, 'agent-thread'],
    [3, 'agent-reply'],
    [4, 'trigger'],
    [5, 'trigger-reply'],
  ])
})

test('a turn that passes only its recent messages appends after all of them and keeps the first message', async () => {
  const stored = store.length
  const lastTwo = store
    .slice(-2)
    .map(({ messageId, role, parts }) => ({ id: messageId, role, parts }))

  recorded.length = 0
  const { count } = await appendTranscriptMessages({
    sessionId: SESSION,
    userId: OWNER,
    title: '',
    // What a window's first user message would make of it.
    firstMessage: 'trigger',
    messages: [...lastTwo, { id: 'late', role: 'user', parts: [{ type: 'text', text: 'late' }] }],
    preserveTitle: true,
  })

  expect(count).toBe(stored + 1)
  expect(store.at(-1)).toMatchObject({ index: stored, messageId: 'late' })
  expect(store.slice(0, 2).map((d) => d.messageId)).toEqual(['photo', 'reply'])
  expect(recorded.some((set) => 'firstMessage' in set && set.messageCount !== undefined)).toBe(
    false,
  )
})

test('only the new runtime output gets that runtime’s file provenance', async () => {
  const messages = uiMessagesToTranscript(
    [
      {
        id: 'reply',
        role: 'assistant',
        parts: [{ type: 'text', text: 'old' }],
        metadata: { fileRuntimeId: 'forged' },
      },
      { id: 'steer-user', role: 'user', parts: [{ type: 'text', text: 'keep going' }] },
      {
        id: 'runtime-reply',
        role: 'assistant',
        parts: [{ type: 'text', text: '/workspace/report.pdf' }],
      },
    ],
    { id: 'source-runtime', firstOutputIndex: 1 },
  )

  await appendTranscriptMessages({
    sessionId: SESSION,
    userId: OWNER,
    title: '',
    firstMessage: '',
    messages,
  })
  expect(store.find((message) => message.messageId === 'runtime-reply')).toMatchObject({
    fileRuntimeId: 'source-runtime',
  })
  expect(store.find((message) => message.messageId === 'steer-user')).not.toHaveProperty(
    'fileRuntimeId',
  )
  expect(store.find((message) => message.messageId === 'reply')).not.toHaveProperty('fileRuntimeId')
})

test('recovered output appends only after its original last message and never duplicates', async () => {
  const before = store.length
  const expected = store.at(-1)!.messageId
  const data = {
    sessionId: SESSION,
    userId: OWNER,
    title: '',
    firstMessage: '',
    messages: [
      {
        id: 'recovered-stream',
        role: 'assistant' as const,
        parts: [{ type: 'text', text: 'actual answer' }],
      },
    ],
  }

  await appendTranscriptMessages(data, 'earlier-message')
  expect(store).toHaveLength(before)
  await appendTranscriptMessages(data, expected)
  expect(store.at(-1)?.messageId).toBe('recovered-stream')
  await appendTranscriptMessages(data, expected)
  expect(store.filter((message) => message.messageId === 'recovered-stream')).toHaveLength(1)
})

test('only an exact delivery-paused prefix can receive the recovered final suffix', () => {
  const parts = [
    { type: 'text', text: 'Working.\n' },
    { type: 'tool-shell', state: 'output-available' },
    { type: 'turn-interrupted', id: 'stream:delivery-paused' },
  ]

  expect(recoveredDeliveryParts(parts, 'stream', 'Working.\nDone.')).toEqual([
    parts[0]!,
    parts[1]!,
    { type: 'text', text: 'Done.' },
  ])
  expect(recoveredDeliveryParts(parts, 'stream', 'Different answer')).toBeUndefined()
  expect(recoveredDeliveryParts(parts, 'other-stream', 'Working.\nDone.')).toBeUndefined()
  expect(recoveredDeliveryParts(parts.slice(0, 2), 'stream', 'Working.\nDone.')).toBeUndefined()
})
