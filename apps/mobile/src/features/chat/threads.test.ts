import { homeChat, threads, waitingCounts } from './threads'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

const at = '2026-01-05T08:00:00Z'
const row = (id: string, extra: object) =>
  ({ sessionId: id, title: id, lastActiveAt: at, ...extra }) as unknown as AgentConversation
const mochi = row('mochi', { title: 'Mochi', avatar: 'pixel', isOwner: true })
const chat = row('chat', {
  title: '',
  kind: 'channel',
  faces: [{ id: 'mochi', name: 'Mochi', agent: { avatar: 'pixel' } }],
  lastMessage: { text: '**Selesai**' },
  activitySeq: 3,
  readSeq: 2,
})
const none = new Set<string>()

test('a Bot has one row: its chat when there is one, else itself', () => {
  expect(threads([mochi], none).map(({ id }) => id)).toEqual(['mochi'])
  expect(threads([mochi, chat], none)).toMatchObject([
    { id: 'chat', title: 'Mochi', group: false, unread: true, last: { text: 'Selesai' } },
  ])
})

test('a group names who spoke last, and Tasks stay out', () => {
  const group = row('g', {
    kind: 'channel',
    group: true,
    faces: [
      { id: 'mochi', name: 'Mochi', agent: {} },
      { id: 'u', name: 'Vina' },
    ],
    title: '',
    lastMessage: { text: 'halo' },
  })
  const task = row('task', { parentSessionId: 'mochi' })

  expect(threads([group, task], none)).toMatchObject([
    {
      id: 'g',
      title: 'Mochi, Vina',
      group: true,
      faces: [{ avatar: 'mochi' }],
      last: { from: 'me' },
    },
  ])
})

test("a question in a Bot's Task shows on the Bot's chat", () => {
  const task = row('task', { parentSessionId: 'mochi' })

  expect(threads([mochi, chat, task], new Set(['task']))).toMatchObject([{ state: 'asks' }])
})

test('drawer counts each decision under its Bot and keeps group requests separate', () => {
  const task = row('task', { parentSessionId: 'mochi' })
  const group = row('group', { kind: 'channel', group: true })
  const waiting = [chat, task, task, group]

  expect(waitingCounts([mochi, chat, task, group], waiting)).toEqual(
    new Map([
      ['mochi', 3],
      ['group', 1],
    ]),
  )
})

test('home restores a writable DM and never falls back to a group', () => {
  const chief = { ...mochi, isChiefOfStaff: true }
  const group = row('group', { kind: 'channel', group: true })
  const other = row('other', { avatar: 'pixel' })

  expect(homeChat([group, other, chief, chat])).toBe('chat')
  expect(homeChat([group, other, chief])).toBe('mochi')
  expect(homeChat([group, other])).toBe('other')
  expect(homeChat([group])).toBeUndefined()
  expect(homeChat([{ ...chat, readOnly: true }, chief])).toBeUndefined()
  const second = { ...chat, sessionId: 'second' }

  expect(homeChat([chat, second], 'second')).toBe('second')
  expect(homeChat([chat, { ...second, archivedAt: at }], 'second')).toBe('chat')
  expect(homeChat([])).toBeUndefined()
})
