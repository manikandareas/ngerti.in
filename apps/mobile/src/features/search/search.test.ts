import { servers } from '../../api/servers'

import { find } from './find'
import { recent, remember } from './recent'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

const mockKv = new Map<string, string>()

jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => mockKv.set(key, value),
  removeItemSync: (key: string) => mockKv.delete(key),
}))
jest.mock('../../api/hooks', () => ({}))
jest.mock('../../api/use-server', () => ({}))
jest.mock('../../api/servers', () => ({ servers: { onRemove: jest.fn() } }))

const row = (title: string, extra: object = {}) =>
  ({ sessionId: title, title, ...extra }) as unknown as AgentConversation

test('the start of a word comes before the middle, accents and case aside', () => {
  const found = find(
    [
      row('Prerelease notes'),
      row('The release'),
      row('Rélease 2'),
      row('Old release', { archivedAt: 'then' }),
      row('Release Bot', { avatar: 'face' }),
      row('release fix', { workspace: { projectId: 'p' } }),
    ],
    ' RELEASE ',
  )

  expect(found.chats.map((one) => one.title)).toEqual([
    'Rélease 2',
    'The release',
    'Prerelease notes',
  ])
  expect(found.bots).toHaveLength(1)
  expect(found.tasks).toHaveLength(1)
  expect(find([row('a')], ' ')).toEqual({ bots: [], chats: [], tasks: [] })
})

test('Flow is a task but a Bot or group with the same mode is still a conversation', () => {
  const result = find(
    [
      row('Test', { taskMode: 'flow' }),
      row('Test Bot', { taskMode: 'flow', avatar: 'x' }),
      row('Test Group', { taskMode: 'flow', kind: 'channel' }),
    ],
    'test',
  )

  expect(result.tasks.map((t) => t.title)).toEqual(['Test'])
  expect(result.chats.map((t) => t.title)).toEqual(['Test Group'])
})

test('eight searches per server, dropped with the server', () => {
  for (const word of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'B', ' ']) remember('s', word)
  remember('t', 'other')

  expect(recent('s')).toEqual(['B', 'i', 'h', 'g', 'f', 'e', 'd', 'c'])
  jest.mocked(servers.onRemove).mock.calls[0][0]('s')
  expect(recent('s')).toEqual([])
  expect(mockKv.has('recent-searches.s')).toBe(false)
  expect(recent('t')).toEqual(['other'])
})
