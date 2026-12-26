import { draftPost, firstUnread, postsOf, sameObjects, withTurn } from './posts'
import { fromStored } from './transcript'

import type { People } from './posts'
import type { Message } from './transcript'
import type { AgentTimelineEvent } from '../../../../web/src/api/agent-timeline-types'
import type { AgentPersistedMessage } from '../../../../web/src/api/agent-types'

const mochi = { id: 'bot', name: 'Mochi', face: { avatar: 'mochi' } }
const channel: People = {
  viewer: { id: 'me', name: 'Vito' },
  owner: true,
  bots: new Map([['bot', mochi]]),
}
const task: People = { ...channel, agent: mochi }

const said = (
  id: string,
  type: 'user' | 'agent' | 'system',
  sender: string,
  more: Partial<AgentPersistedMessage> = {},
) =>
  fromStored({
    id,
    role: 'user',
    parts: [{ type: 'text', text: id }],
    metadata: {
      version: 1,
      sender: { type, id: sender, displayName: sender },
      source: 'ngertiin',
      sentAt: '2026-12-24T07:00:00.000Z',
    },
    ...more,
  })
const plain = (id: string, role: 'user' | 'assistant', at = 0): Message => ({
  id,
  role,
  at,
  parts: [{ type: 'text', text: id }],
})

test('who wrote a post in a chat, and which one is mine', () => {
  const posts = postsOf(
    [
      said('a', 'user', 'me'),
      said('b', 'agent', 'bot'),
      said('c', 'user', 'vina'),
      said('d', 'agent', 'gone'),
    ],
    channel,
  )

  expect(posts.map(({ id, mine, sender }) => [id, mine, sender])).toEqual([
    ['a', true, { id: 'me', name: 'me' }],
    ['b', false, { id: 'bot', name: 'bot', face: { avatar: 'mochi' } }],
    ['c', false, { id: 'vina', name: 'vina' }],
    // A Bot that left still has a face, so its words are drawn as a Bot's.
    ['d', false, { id: 'gone', name: 'gone', face: { avatar: 'gone' } }],
  ])
})

test('a notice is a post that nobody wrote; what else the system says is not shown in a chat', () => {
  const notices = ['ngertiin:decision', 'ngertiin:decision:channel', 'ngertiin:chat', 'board'].map(
    (sender) => said(sender, 'system', sender),
  )
  const codes = (people: People) =>
    postsOf(notices, people).map(({ sender, mine, parts: [part] }) => [
      part.type === 'notice' && part.code,
      sender,
      mine,
    ])

  expect(codes(channel)).toEqual([
    ['decision', undefined, false],
    ['decision', undefined, false],
    ['owner', undefined, false],
  ])
  expect(codes(task).at(-1)).toEqual(['other', undefined, false])
  // What the system wrote for the Bot is not for people.
  expect(JSON.stringify(postsOf(notices, task))).not.toContain('"text"')
})

test('a post without words or files is left out, and one without a sender unless it was imported', () => {
  expect(
    postsOf(
      [
        said('a', 'agent', 'bot', { parts: [{ type: 'text', text: '' }] }),
        plain('b', 'user'),
        {
          ...plain('c', 'user'),
          parts: [{ type: 'text', text: '[Imported conversation history — x]' }],
        },
      ],
      channel,
    ).map(({ id, sender, mine }) => [id, sender, mine]),
  ).toEqual([['c', undefined, false]])
})

test('in a Task the Bot replies, and an old message without a sender is the owner’s', () => {
  const messages = [plain('q', 'user'), plain('a', 'assistant')]

  expect(postsOf(messages, task).map(({ mine, sender }) => [mine, sender])).toEqual([
    [true, undefined],
    [false, mochi],
  ])
  expect(postsOf(messages, { ...task, owner: false })[0].mine).toBe(false)
})

const event = (kind: string, at: number, more: object = {}) =>
  ({ kind, at: new Date(at).toISOString(), text: 'x', ...more }) as AgentTimelineEvent

test('a declined or expired request leaves only its outcome even in an empty DM', () => {
  const events = [
    event('permission_not_granted', 1000, { outcome: 'expired', text: 'private' }),
    event('permission_not_granted', 1500, { outcome: 'denied', text: 'private' }),
    event('permission_not_granted', 2000, { outcome: 'unknown' }),
  ]
  const shown = postsOf([], channel, events, true)

  expect(shown.map(({ parts }) => parts[0])).toEqual([
    { type: 'notice', code: 'permissionExpired', at: 1000 },
    { type: 'notice', code: 'permissionDenied', at: 1500 },
  ])
  expect(JSON.stringify(shown)).not.toContain('private')
})

test('the lines of the chat itself stand between the posts by their time', () => {
  const messages = [said('a', 'user', 'me'), said('b', 'agent', 'bot')].map((message, i) => ({
    ...message,
    at: 1000 * (i + 1),
  }))
  const events = [
    event('agents_paused', 1500, { turns: 10 }),
    event('agent_reply_failed', 3000, { agentId: 'bot', cause: 'offline' }),
    event('delegated', 1500, {
      delegation: {
        via: 'create_thread',
        from: { sessionId: 'bot', title: 'Mochi' },
        to: { sessionId: 'task', title: 'Laporan', avatar: 'kiko', avatarBackground: 'mint' },
      },
    }),
    event('runtime_moved', 1600),
    event('agents_paused', 10, { turns: 10 }),
  ]
  const shown = postsOf(messages, channel, events)

  expect(shown.map(({ id, parts: [part] }) => (part.type === 'notice' ? part : id))).toEqual([
    'a',
    { type: 'notice', code: 'agents_paused', count: 10, at: 1500 },
    {
      type: 'notice',
      code: 'delegated',
      fromFace: mochi.face,
      toFace: { avatar: 'kiko', background: 'mint' },
      name: 'Mochi',
      target: 'Laporan',
      sessionId: 'task',
      at: 1500,
    },
    'b',
    { type: 'notice', code: 'agent_reply_failed', name: 'Mochi', sessionId: 'bot', at: 3000 },
  ])
  expect(new Set(shown.map(({ id }) => id)).size).toBe(shown.length)
  // With every older page read, the first line has its place too.
  expect(postsOf(messages, channel, events, true)).toHaveLength(6)
})

test('a reply that runs stands after the message that began it, and ends in the stored one', () => {
  const history = [plain('1', 'user'), plain('2', 'assistant'), plain('3', 'user')]
  const reply = plain('run', 'assistant')
  const turn = { messages: [plain('3', 'user'), reply], ended: false }
  const ids = (messages: Message[]) => messages.map(({ id }) => id)

  expect(withTurn(history, undefined)).toBe(history)
  expect(ids(withTurn(history, turn))).toEqual(['1', '2', '3', 'run'])
  // Not stored yet, and stored.
  expect(withTurn(history.slice(0, 2), turn).slice(2)).toEqual(turn.messages)
  const stored = [...history, { ...reply, at: 5 }]

  expect(withTurn(stored, turn).at(-1)).toBe(reply)
  expect(withTurn(stored, { ...turn, ended: true })).toBe(stored)
  // An error that the server did not keep does not hide what came after it.
  const later = [...history, plain('4', 'user')]

  expect(ids(withTurn(later, { ...turn, ended: true }))).toEqual(['1', '2', '3', 'run', '4'])
})

test('a post stays the same object until it changes', () => {
  const read = () => postsOf([said('a', 'user', 'me'), said('b', 'agent', 'bot')], channel)
  const first = sameObjects([], read())
  const again = sameObjects(first, read())

  expect(again).toBe(first)
  const grown = sameObjects(first, [
    ...read().slice(0, 1),
    { ...read()[1], parts: [{ type: 'text', text: 'b, lagi' }] },
  ])

  expect(grown[0]).toBe(first[0])
  expect(grown[1]).not.toBe(first[1])
  // One more in front moves the others without changing them.
  expect(sameObjects(first, [...postsOf([said('0', 'user', 'me')], channel), ...read()])[1]).toBe(
    first[0],
  )
})

test('a draft is mine, with what it answers', () => {
  const draft = {
    id: 'd',
    streamId: 's',
    sessionId: 'c',
    text: 'Halo',
    files: [{ uri: 'file:///a', fileName: 'a.pdf', size: 1 }],
    reply: { id: 'b', author: 'Mochi', text: 'Sudah' },
    at: 5,
  }

  expect(draftPost(draft, channel.viewer)).toEqual({
    id: 'd',
    role: 'user',
    from: 'user',
    sender: { id: 'me', name: 'Vito' },
    mine: true,
    reply: draft.reply,
    at: 5,
    parts: [{ type: 'text', text: 'Halo' }],
    draft,
  })
})

test('the first unread post is counted from the end, past my own', () => {
  const posts = postsOf(
    [
      said('a', 'agent', 'bot'),
      said('b', 'user', 'me'),
      said('c', 'agent', 'bot'),
      said('d', 'agent', 'bot'),
    ],
    channel,
  )

  expect(firstUnread(posts, { activitySeq: 9, readSeq: 9 }, false)).toBeUndefined()
  expect(firstUnread(posts, {}, false)).toBeUndefined()
  expect(firstUnread(posts, { activitySeq: 9, readSeq: 8 }, false)).toBe('d')
  expect(firstUnread(posts, { activitySeq: 9, readSeq: 6 }, false)).toBe('c')
  expect(firstUnread(posts, { activitySeq: 9, readSeq: 0 }, false)).toBe('a')
  // In a Task only replies count.
  const chat = postsOf(
    ['1', '2', '3', '4'].map((id, i) => plain(id, i % 2 ? 'assistant' : 'user')),
    task,
  )

  expect(firstUnread(chat, { activitySeq: 2, readSeq: 1 }, true)).toBe('4')
  expect(firstUnread(chat, { activitySeq: 2, readSeq: 0 }, true)).toBe('2')
})

test('a quote of my own message says so, not my account name', () => {
  const quoting = (id: string): Message => ({
    ...plain('answer', 'assistant'),
    from: 'agent',
    sender: { id: 'bot', name: 'Mochi' },
    reply: { id, author: 'me@example.com', text: 'q' },
  })
  const mine: Message = {
    ...plain('q', 'user'),
    from: 'user',
    sender: { id: 'me', name: 'me@example.com' },
  }
  const authors = (id: string) =>
    postsOf([mine, quoting(id)], {
      viewer: { id: 'me', name: 'x' },
      owner: true,
      bots: new Map(),
    }).at(-1)?.reply?.author

  expect(authors('q')).toBe('You')
  expect(authors('older')).toBe('me@example.com')
})

test('timeline bars only expose display values and the linked conversation', () => {
  const events = [
    event('runtime_moved', 1000, { to: { label: 'Studio' }, text: 'private' }),
    event('settings_changed', 1100, {
      settings: [{ setting: 'model', to: { value: 'private', name: 'Model A' } }],
    }),
    event('conversation_forked', 1200, { forkSessionId: 'child' }),
    event('participant_removed', 1300, { actor: { id: 'a' }, target: { id: 'a', name: 'Aria' } }),
  ]

  expect(postsOf([], channel, events, true).map((post) => post.parts[0])).toEqual([
    { type: 'notice', code: 'runtime_moved', at: 1000, target: 'Studio' },
    { type: 'notice', code: 'settings_changed', at: 1100, target: 'Model A' },
    { type: 'notice', code: 'conversation_forked', at: 1200, sessionId: 'child' },
    { type: 'notice', code: 'participant_left', at: 1300, name: 'Aria' },
  ])
})
