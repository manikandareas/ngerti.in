/** @jest-environment ./src/features/work/new-york.env.js */
import { byId } from '../chat/bots'

import { routineBot, timeline } from './timeline'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'

const routine = (id: string, more: Partial<AgentTrigger> = {}): AgentTrigger => ({
  id,
  userId: 'u',
  name: id,
  triggerType: 'cron',
  messageTemplate: '',
  enabled: true,
  canManage: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...more,
})
const at = (text: string) => Date.parse(text)
const noon = at('2026-12-25T12:00:00-05:00')
const titles = (rows: { title: string }[]) => rows.map((row) => row.title)

test('today runs from local midnight to local midnight', () => {
  const now = noon
  const { past, coming } = timeline(
    [
      routine('yesterday', { lastRunAt: '2026-12-24T23:59:00-05:00' }),
      routine('first', { lastRunAt: '2026-12-25T00:01:00-05:00' }),
      // Already the 26th in UTC, still today here.
      routine('late', { nextRunAt: '2026-12-25T23:00:00-05:00' }),
      routine('tomorrow', { nextRunAt: '2026-12-26T00:01:00-05:00' }),
    ],
    [],
    now,
  )

  expect(titles(past)).toEqual(['first'])
  expect(titles(coming)).toEqual(['late'])
})

test('the full routine list includes future dates in the selected time zone', () => {
  const rows = timeline(
    [
      routine('next week', {
        nextRunAt: '2027-01-02T02:00:00Z',
        timeZone: 'Asia/Makassar',
        scheduleDescription: 'Weekdays at 10:00 Asia/Makassar',
      }),
    ],
    [],
    noon,
    undefined,
    true,
  )

  expect(rows.coming[0].schedule).toContain('WITA')
  expect(rows.coming[0].schedule).not.toContain('Asia/Makassar')
  expect(rows.coming[0].at).toBe(Date.parse('2027-01-02T02:00:00Z'))
})

test('a clock change keeps the short day whole', () => {
  // 8 March 2026 has 23 hours in New York.
  expect(new Date('2026-03-08T12:00:00Z').getTimezoneOffset()).toBe(240)
  const { past, coming } = timeline(
    [
      routine('before', { lastRunAt: '2026-03-08T00:30:00-05:00' }),
      routine('after', { nextRunAt: '2026-03-08T23:30:00-04:00' }),
      routine('next', { nextRunAt: '2026-03-09T00:30:00-04:00' }),
    ],
    [],
    at('2026-03-08T12:00:00-04:00'),
  )

  expect(titles(past)).toEqual(['before'])
  expect(titles(coming)).toEqual(['after'])
})

test('a paused Routine is only in the future part, marked paused', () => {
  const { past, coming } = timeline(
    [
      routine('paused', { enabled: false, lastRunAt: '2026-12-25T08:00:00-05:00' }),
      routine('soon', { nextRunAt: '2026-12-25T13:00:00-05:00' }),
      routine('hook', { triggerType: 'webhook', enabled: false }),
    ],
    [],
    noon,
  )

  expect(past).toEqual([])
  expect(coming.map(({ title, paused }) => [title, paused])).toEqual([
    ['soon', false],
    ['paused', true],
  ])
})

test('a missed run is marked, and a failed one says which way', () => {
  const { past } = timeline(
    [
      routine('failed', {
        projectDelivery: { state: 'blocked', at: '2026-12-25T09:00:00-05:00', sessionId: 's' },
      }),
      routine('missed', {
        lastRunAt: '2026-12-24T07:00:00-05:00',
        missedRunAt: '2026-12-25T07:00:00-05:00',
      }),
    ],
    [],
    noon,
  )

  expect(past.map(({ title, state, code, chat }) => [title, state, code, chat])).toEqual([
    ['missed', 'missed', undefined, undefined],
    ['failed', 'failed', 'blocked', 's'],
  ])
})

test('a start without a result is at work while its chat is, and failed after that', () => {
  const now = noon
  const chat = (sessionId: string, more: Partial<AgentConversation> = {}) =>
    ({ sessionId, ...more }) as AgentConversation
  const fired = {
    lastRunAt: '2026-12-24T09:00:00-05:00',
    lastFiredAt: '2026-12-25T09:00:00-05:00',
  }
  const { past } = timeline(
    [
      routine('busy', { ...fired, targetSessionId: 'busy' }),
      routine('stopped', { ...fired, targetSessionId: 'idle' }),
      routine('check', { ...fired, heartbeatOutcome: 'failed' }),
      routine('fresh', { ...fired, lastFiredAt: '2026-12-25T11:59:00-05:00' }),
      routine('done', { ...fired, lastRunAt: '2026-12-25T09:04:00-05:00' }),
      // It fired, but its computer stayed off.
      routine('missed', { ...fired, missedRunAt: '2026-12-25T09:00:00-05:00' }),
      routine('quota', { ...fired, projectDelivery: { state: 'waiting', at: fired.lastFiredAt } }),
    ],
    [chat('busy', { activeRun: { streamId: 'stream', startedAt: null } }), chat('idle')],
    now,
  )

  expect(Object.fromEntries(past.map(({ title, state, code }) => [title, code ?? state]))).toEqual({
    busy: 'running',
    stopped: 'failed',
    check: 'check_failed',
    fresh: 'running',
    done: 'done',
    missed: 'missed',
    quota: 'waiting',
  })
})

test('a one-time Routine that ran today is in the past, with nothing left to change', () => {
  const { past, coming } = timeline(
    [
      routine('once', {
        enabled: false,
        onceAt: '2026-12-25T08:00:00-05:00',
        lastRunAt: '2026-12-25T08:02:00-05:00',
      }),
    ],
    [],
    noon,
  )

  expect(past).toMatchObject([{ title: 'once', state: 'done', canManage: false }])
  expect(coming).toEqual([])
})

test('a waiting delivery uses its reset, not the elapsed one-time schedule', () => {
  const now = noon
  const then = '2026-12-25T08:00:00-05:00'
  const resetAt = '2026-12-25T16:45:00-05:00'
  const { past, coming } = timeline(
    [
      routine('waiting', {
        onceAt: then,
        nextRunAt: then,
        projectDelivery: { state: 'waiting', at: then, resetAt },
      }),
      routine('elapsed', { onceAt: then, nextRunAt: then }),
      routine('old', { nextRunAt: '2026-12-25T11:58:00-05:00' }),
    ],
    [],
    now,
  )

  expect(past).toMatchObject([{ title: 'waiting', state: 'waiting' }])
  expect(coming).toMatchObject([{ title: 'waiting', at: at(resetAt) }])
})

test('a paused safety-limit loop can resume, a finished loop and cancelled continuation cannot', () => {
  const paused = { enabled: false, triggerType: 'loop' } as const
  const { coming } = timeline(
    [
      routine('safety', { ...paused, loopProgress: { runs: 12, reason: 'safety_limit' } }),
      routine('ended', { ...paused, loopProgress: { runs: 8, reason: 'run_limit' } }),
      routine('cancelled', {
        enabled: false,
        projectPolicy: {
          projectId: 'p',
          target: 'current',
          resumeAtReset: true,
          continueAtReset: true,
        },
      }),
    ],
    [],
    noon,
  )

  expect(coming).toMatchObject([{ title: 'safety', paused: true, canManage: true }])
})

test('a group Routine shows the selected Bot and opens the group', () => {
  const { coming } = timeline(
    [
      routine('group', {
        targetSessionId: 'room',
        groupRoutineExecutor: 'bot',
        nextRunAt: '2026-12-25T16:00:00-05:00',
      }),
    ],
    [
      {
        sessionId: 'room',
        kind: 'channel',
        group: true,
        teamId: 't',
        isOwner: true,
        agentSessionIds: ['bot'],
      },
      { sessionId: 'bot', title: 'Aria', avatar: 'aria', teamId: 't', isOwner: true },
    ] as AgentConversation[],
    noon,
  )

  expect(coming).toMatchObject([{ bot: { name: 'Aria' }, chat: 'room' }])
})

test('auto prefers the lead, then an active member of the same owner and team', () => {
  const owner = { id: 'u', name: 'Alex', email: 'alex@example.org' }
  const member = { teamId: 't', owner, avatar: 'aria' }
  const rows = byId([
    {
      sessionId: 'room',
      kind: 'channel',
      group: true,
      teamId: 't',
      owner,
      leadAgentSessionId: 'lead',
      agentSessionIds: ['absent', 'otherTeam', 'otherOwner', 'active', 'lead'],
    },
    { ...member, sessionId: 'otherTeam', teamId: 'u' },
    { ...member, sessionId: 'otherOwner', owner: { ...owner, id: 'someone-else' } },
    { ...member, sessionId: 'active' },
    { ...member, sessionId: 'lead' },
    { ...member, sessionId: 'removed' },
    { sessionId: 'task', parentSessionId: 'active' },
  ] as AgentConversation[])
  const executor = (groupRoutineExecutor: string) =>
    routineBot(rows, routine('group', { targetSessionId: 'room', groupRoutineExecutor }))

  expect(executor('auto')?.id).toBe('lead')
  rows.set('lead', { ...rows.get('lead')!, archivedAt: '2026-12-25T14:00:00Z' })
  expect(executor('auto')?.id).toBe('active')
  expect(executor('lead')).toBeUndefined()
  expect(executor('removed')).toBeUndefined()
  expect(routineBot(rows, routine('regular', { targetSessionId: 'task' }))?.id).toBe('active')
})
