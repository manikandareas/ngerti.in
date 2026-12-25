import { expectedWorkspace, groupTasks, organize } from './groups'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

const mockSend = jest.fn()

jest.mock('../../api/hooks', () => ({}))
jest.mock('../../api/queries', () => ({
  keys: { conversations: () => [] },
  queryClient: { invalidateQueries: () => Promise.resolve() },
}))
jest.mock('../../api/servers', () => ({
  servers: { active: () => ({ id: 's', teamId: 't1' }) },
}))
jest.mock('../../api/use-server', () => ({ apiFor: () => ({ send: mockSend }) }))
jest.mock('../../kit/use-now', () => ({}))

const NOW = Date.parse('2026-12-25T10:00:00Z')
const later = new Date(NOW + 1000).toISOString()
const earlier = new Date(NOW - 1000).toISOString()
const computer = { ownerId: 'u1', deviceId: 'd1' }

const task = (sessionId: string, extra: Partial<AgentConversation> = {}) =>
  ({
    sessionId,
    title: sessionId,
    lastActiveAt: earlier,
    activitySeq: 2,
    readSeq: 1,
    workspace: { kind: 'folder', path: '/w/app', runtimeId: 'r', projectId: 'p', computer },
    ...extra,
  }) as AgentConversation

const groupsOf = (row: AgentConversation) =>
  Object.entries(groupTasks([row], NOW))
    .filter(([, list]) => list.length)
    .map(([name, list]) => `${name}:${list[0].state}`)

test.each([
  ['ready: idle with unread activity', {}, 'ready:ready'],
  ['running, never ready: a run is under way', { activeRun: { streamId: 'x' } }, 'running:working'],
  [
    'running: a Bot that asks in the middle of a run',
    { activeRun: {}, inputRequests: [{ status: 'open' }] },
    'running:asks',
  ],
  ['running: read and not settled is still open', { readSeq: 2 }, 'running:idle'],
  [
    'snoozed: the time has not come',
    { projectOrganization: { snoozedUntil: later } },
    'snoozed:ready',
  ],
  [
    'ready again: the snooze ended',
    { projectOrganization: { snoozedUntil: earlier } },
    'ready:ready',
  ],
  ['done: settled', { projectOrganization: { settledAt: earlier } }, 'done:ready'],
  [
    'ready: a stopped run the person has not read',
    { runtimeState: { state: 'interrupted' } },
    'ready:failed',
  ],
])('%s', (_reason, extra, expected) => {
  expect(groupsOf(task('a', extra as Partial<AgentConversation>))).toEqual([expected])
})

test('only the person’s own project conversations are Tasks, pinned first', () => {
  const bot = task('bot', { title: 'Aria', avatar: 'a', workspace: undefined })
  const rows = [
    bot,
    task('group', { kind: 'channel' }),
    task('theirs', { isOwner: false }),
    task('chat', { workspace: undefined }),
    task('new', { lastActiveAt: later }),
    task('pinned', { projectBot: { sessionId: 'bot' }, projectOrganization: { pinned: true } }),
  ]
  const { ready } = groupTasks(rows, NOW, new Map([['p', 'App']]))

  expect(ready.map(({ id }) => id)).toEqual(['pinned', 'new'])
  expect(ready[0]).toMatchObject({ project: 'App', bot: { name: 'Aria', face: { avatar: 'a' } } })
  expect(groupTasks(rows, NOW).ready[1].project).toBe('app')
})

test('a snooze is sent as a time, with the activity the person saw', async () => {
  await organize('a b', { snoozedUntil: NOW, lastActiveAt: earlier })

  expect(mockSend).toHaveBeenCalledWith(
    'PATCH',
    '/agent/conversations/a%20b/project-organization?teamId=t1',
    { snoozedUntil: '2026-12-25T10:00:00.000Z', lastActiveAt: earlier },
  )
  expect(expectedWorkspace(task('a'))).toEqual({ path: '/w/app', computer, workspaceId: undefined })
})
