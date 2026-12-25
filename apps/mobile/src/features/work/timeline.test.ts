/** @jest-environment ./src/features/work/new-york.env.js */
import { timeline } from './timeline'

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
const titles = (rows: { title: string }[]) => rows.map((row) => row.title)

test('today runs from local midnight to local midnight', () => {
  const now = at('2026-12-25T12:00:00-05:00')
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
    at('2026-12-25T12:00:00-05:00'),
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
    at('2026-12-25T12:00:00-05:00'),
  )

  expect(past.map(({ title, state, code, chat }) => [title, state, code, chat])).toEqual([
    ['missed', 'missed', undefined, undefined],
    ['failed', 'failed', 'blocked', 's'],
  ])
})

test('a start without a result is at work while its chat is, and failed after that', () => {
  const now = at('2026-12-25T12:00:00-05:00')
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
    [
      chat('busy', { runtimeState: { state: 'active' } } as Partial<AgentConversation>),
      chat('idle'),
    ],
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
    at('2026-12-25T12:00:00-05:00'),
  )

  expect(past).toMatchObject([{ title: 'once', state: 'done', canManage: false }])
  expect(coming).toEqual([])
})
