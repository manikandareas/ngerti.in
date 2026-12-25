import { servers } from '../../api/servers'

import { asMessage, reviewComments } from './comments'

const mockKv = new Map<string, string>()

jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    mockKv.set(key, value)
  },
  removeItemSync: (key: string) => mockKv.delete(key),
}))
jest.mock('../../api/servers', () => ({
  servers: { active: () => ({ id: 's' }), onRemove: jest.fn() },
}))

test('comments are kept per revision and become one message', () => {
  const comments = reviewComments('task', 'rev')
  const changed = jest.fn()

  comments.subscribe(changed)
  comments.set('a.ts', 3, 'const b = 2', 'old')
  comments.set('a.ts', 3, 'const b = 3', 'why 3?')
  comments.set('a.ts', 3, 'const b = 2', 'keep this')

  expect(comments.list()).toBe(comments.list())
  expect(reviewComments('task', 'next').list()).toEqual([])
  expect(asMessage(comments.list())).toBe(
    'Review comments on your changes:\n\na.ts:3\n> const b = 2\nkeep this\n\na.ts:3\n> const b = 3\nwhy 3?',
  )
  comments.remove('a.ts', 3, 'const b = 2')
  expect(comments.list()).toHaveLength(1)
  expect(changed).toHaveBeenCalledTimes(4)

  jest.mocked(servers.onRemove).mock.calls[0][0]('s')
  expect(comments.list()).toEqual([])
})
