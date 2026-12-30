import { ApiError } from '../../api/client'
import { onDelivery } from '../../system/offer'

import { deliver } from './delivery'
import { live } from './live'
import { reload } from './read'

import type { Draft } from './outbox'
import type { Detail } from './read'
import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'

let mockChat: Partial<Detail>

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('./outbox', () => ({ outbox: {} }))
jest.mock('./live', () => ({ live: { start: jest.fn(), get: () => ({}) } }))
jest.mock('./read', () => ({
  pathOf: (id: string, rest: string) => `/agent/conversations/${id}${rest}`,
  reload: jest.fn(() => Promise.resolve(mockChat)),
}))
jest.mock('../../api/hooks', () => ({}))
jest.mock('../../api/files', () => ({ upload: () => Promise.resolve('g1') }))
jest.mock('../../api/queries', () => ({
  keys: { conversation: () => ['one'], conversations: () => ['all'] },
  queryClient: {
    getQueryData: () => mockChat,
    invalidateQueries: () => Promise.resolve(),
  },
}))

const send = jest.fn((..._: unknown[]) => Promise.resolve({}))
const session = {
  api: { send } as unknown as Api,
  server: { id: 's', teamId: 't', user: { id: 'u', name: 'Manik' } } as Server,
}
const draft: Draft = {
  id: 'm1',
  streamId: 'r1',
  sessionId: 'c1',
  text: 'Halo',
  files: [],
  reply: { id: 'm0', author: 'Mochi', text: 'satu\ndua' },
  at: 1,
}
const start = jest.mocked(live.start)

beforeEach(() => jest.clearAllMocks())

test('a chat gets the message under its own id, with what it answers', async () => {
  mockChat = { kind: 'channel' }
  await deliver(session, draft, jest.fn())
  expect(send).toHaveBeenCalledWith('POST', '/agent/conversations/c1/channel-messages?teamId=t', {
    id: 'm1',
    text: 'Halo',
    upload: undefined,
    mentions: undefined,
    replyTo: 'm0',
  })
  expect(start).not.toHaveBeenCalled()
})

test('a revision keeps its exact work link and cannot become a standalone prompt', async () => {
  const revision = { ...draft, reply: undefined, workId: 'work-1' }

  mockChat = { kind: 'channel' }
  await deliver(session, revision, jest.fn())
  expect(send).toHaveBeenCalledWith(
    'POST',
    '/agent/conversations/c1/channel-messages?teamId=t',
    expect.objectContaining({ id: 'm1', workId: 'work-1' }),
  )
  mockChat = {}
  await expect(deliver(session, revision, jest.fn())).rejects.toMatchObject({
    code: 'work_unavailable',
  })
  expect(start).not.toHaveBeenCalled()
})

test('only the first confirmed post offers a watch, and a failure never prompts', async () => {
  const listener = jest.fn()
  const stop = onDelivery(listener)

  try {
    mockChat = { kind: 'channel', messageCount: 0, watching: false }
    send.mockRejectedValueOnce(new TypeError('offline'))
    await expect(deliver(session, draft, jest.fn())).rejects.toThrow('offline')
    expect(listener).not.toHaveBeenCalled()
    await deliver(session, draft, jest.fn())
    expect(listener).toHaveBeenCalledWith({ server: session.server, firstMessage: 'c1' })

    mockChat = { ...mockChat, messageCount: 2 }
    await deliver(session, draft, jest.fn())
    expect(listener).toHaveBeenLastCalledWith({ server: session.server, firstMessage: undefined })
  } finally {
    stop()
  }
})

test('files are uploaded once, and the draft remembers where they are', async () => {
  const uploaded = jest.fn()
  const files = [{ uri: 'file:///a', fileName: 'a.txt', size: 1 }]

  mockChat = { kind: 'channel' }
  await deliver(session, { ...draft, files }, uploaded)
  expect(uploaded).toHaveBeenCalledWith('g1')
  expect(send.mock.calls[0]?.[2]).toMatchObject({ upload: 'g1' })
})

test('a Task gets the quote as Markdown and the number of messages before it', async () => {
  mockChat = { messages: [{}, {}] as Detail['messages'], messagesFirstIndex: 40 }
  await deliver(session, draft, jest.fn())
  expect(start.mock.calls[0]?.[1]).toMatchObject({
    streamId: 'r1',
    baseIndex: 42,
    messages: [{ id: 'm1', parts: [{ type: 'text', text: '> satu\n> dua\n\nHalo' }] }],
  })
})

test('a chat that went on elsewhere is read again, and the message is never sent twice', async () => {
  mockChat = { messages: [{ id: 'a' }] as Detail['messages'] }
  start.mockRejectedValueOnce(new ApiError(409, 'transcript_out_of_sync', ''))
  jest.mocked(reload).mockResolvedValueOnce({ messages: [{ id: 'a' }, { id: 'b' }] } as Detail)
  await deliver(session, draft, jest.fn())
  expect(start.mock.calls.map(([, body]) => body.baseIndex)).toEqual([1, 2])

  start.mockClear()
  start.mockRejectedValueOnce(new ApiError(409, 'transcript_out_of_sync', ''))
  jest.mocked(reload).mockResolvedValueOnce({ messages: [{ id: 'a' }, { id: 'm1' }] } as Detail)
  await deliver(session, draft, jest.fn())
  expect(start).toHaveBeenCalledTimes(1)
})
