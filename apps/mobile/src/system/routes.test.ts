import { destination, openPush, readPush } from './routes'

import type { Server } from '../api/servers'

const server: Server = {
  id: 'work',
  name: 'Office',
  origin: 'https://one.example',
  teamId: 'team',
  user: { id: 'me', name: 'Ada' },
}
const other = { ...server, id: 'home', origin: 'https://two.example' }
const mockList = [server, other]
const mockActivate = jest.fn()
const mockSignedIn = jest.fn(() => true)

jest.mock('../api/servers', () => ({
  servers: {
    list: () => mockList,
    signedIn: () => mockSignedIn(),
    activate: (id: string) => mockActivate(id),
  },
}))

const tap = { server: other.origin, accountId: 'me', teamId: 'team', sessionId: 'thread' }
const data = { ...tap, decision: { kind: 'permission', id: 'w-1', answerToken: 'one-use' } }

test.each([
  data,
  { data },
  { trigger: { payload: data }, content: { data: {} } },
  { data: { body: JSON.stringify(data) } },
  { data: { dataString: JSON.stringify(data) } },
])('the same card opens from APNs and both FCM envelopes', (content) => {
  const parsed = readPush(content)!

  expect(parsed.server).toBe(other.origin)
  expect(destination(parsed)).toBe('/deck?key=permission:w-1')
  expect(destination(parsed)).not.toContain('one-use')
})

test('a tap activates the destination before opening it and rechecks sign-in', () => {
  const visit = jest.fn()
  const request = readPush(tap)!

  expect(openPush(request, visit, 'open-reply')).toBe(true)
  expect(mockActivate).toHaveBeenCalledWith('home')
  expect(mockActivate.mock.invocationCallOrder[0]).toBeLessThan(visit.mock.invocationCallOrder[0])
  expect(visit).toHaveBeenCalledWith('/chat/thread?compose=1')
  mockSignedIn.mockReturnValueOnce(false)
  expect(openPush(request, visit)).toBe(false)
  expect(visit).toHaveBeenCalledTimes(1)
  expect(destination(request)).toBe('/chat/thread')
})

test('unknown or signed-out accounts, other teams and malformed deliveries are ignored', () => {
  for (const changes of [
    { server: `${other.origin}.elsewhere` },
    { server: `${other.origin}/path` },
    { accountId: 'stranger' },
    { teamId: 'someone-else' },
    { sessionId: '../settings' },
    { decision: { kind: 'unknown', id: 'q' } },
    { decision: { kind: 'permission' } },
    { kind: 'activity' },
    { kind: 'badge' },
  ])
    expect(readPush({ ...data, ...changes })).toBeNull()
  for (const item of [null, 2, [], { body: '{' }, { dataString: '{' }])
    expect(readPush(item)).toBeNull()
  mockSignedIn.mockReturnValueOnce(false)
  expect(readPush(tap)).toBeNull()
})
