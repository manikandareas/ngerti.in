import { describe, expect, test } from 'bun:test'

import {
  localClock,
  nextActiveSlot,
  proactiveSendBlocked,
  proactiveTurnContext,
  withinActiveHours,
} from './proactive'

import type { ProactiveState } from './proactive'

const zone = 'Asia/Jakarta' // UTC+7, no DST
const hours = { from: 8, until: 21 }
const at = (local: string) => new Date(`${local}+07:00`)
const base: ProactiveState = { activeHours: hours }

describe('active hours', () => {
  test('boundaries in Asia/Jakarta', () => {
    expect(withinActiveHours(localClock(at('2026-12-11T07:59:00'), zone), hours)).toBe(false)
    expect(withinActiveHours(localClock(at('2026-12-11T08:00:00'), zone), hours)).toBe(true)
    expect(withinActiveHours(localClock(at('2026-12-11T20:59:00'), zone), hours)).toBe(true)
    expect(withinActiveHours(localClock(at('2026-12-11T21:00:00'), zone), hours)).toBe(false)
    expect(localClock(at('2026-12-11T23:30:00'), zone).day).toBe('2026-12-11')
  })
  test('a short interval within the opening hour keeps its requested cadence', () => {
    expect(nextActiveSlot(at('2026-12-11T08:10:00'), 900, hours, zone)).toEqual(
      at('2026-12-11T08:25:00'),
    )
  })
  test('wrapping range and next slot', () => {
    expect(withinActiveHours({ day: 'd', hour: 23, minute: 0 }, { from: 22, until: 6 })).toBe(true)
    expect(withinActiveHours({ day: 'd', hour: 12, minute: 0 }, { from: 22, until: 6 })).toBe(false)
    const next = nextActiveSlot(at('2026-12-11T21:10:00'), 3600, hours, zone)

    expect(next.toISOString()).toBe(at('2026-12-12T08:00:00').toISOString())
    // Shortly before opening, the check waits for the opening itself, not a step past it.
    const early = nextActiveSlot(at('2026-12-12T07:40:30'), 3600, hours, zone)

    expect(early.toISOString()).toBe(at('2026-12-12T08:00:00').toISOString())
    // A non-whole-hour zone keeps its own opening time.
    const india = nextActiveSlot(new Date('2026-12-11T16:00:00Z'), 3600, hours, 'Asia/Kolkata')

    expect(india.toISOString()).toBe(new Date('2026-12-12T02:30:00Z').toISOString())
  })
})

describe('proactiveTurnContext', () => {
  const clock = { day: '2026-12-11', hour: 9, minute: 0 }

  test('signals arrive as data with how to use them; none means no signal text', () => {
    const signal = { kind: 'goal_blocked', summary: 'Goal blocked', topicKey: 'goal:g1' }
    const withSignals = proactiveTurnContext(base, clock, zone, false, {
      wakeReason: 'signals',
      signals: [signal],
    })

    expect(withSignals).toContain('Signals are facts the server observed')
    expect(withSignals).toContain('"wakeReason":"signals"')
    expect(withSignals).toContain('"topicKey":"goal:g1"')
    expect(proactiveTurnContext(base, clock, zone, false)).not.toContain('Signals')
  })
})

describe('proactiveSendBlocked', () => {
  test('mail is drafted, never sent, forwarded or deleted', () => {
    for (const tool of [
      'GMAIL_SEND_EMAIL',
      'GMAIL_REPLY_TO_THREAD',
      'GMAIL_SEND_DRAFT',
      'GMAIL_FORWARD_MESSAGE',
      'GMAIL_MOVE_TO_TRASH',
      'GMAIL_MOVE_THREAD_TO_TRASH',
      'GMAIL_DELETE_THREAD',
      'GMAIL_CREATE_FILTER',
      'gmail_send_email',
    ])
      expect(proactiveSendBlocked(tool)).toBe(true)
    for (const tool of ['GMAIL_CREATE_EMAIL_DRAFT', 'GMAIL_FETCH_EMAILS', 'GMAIL_LIST_DRAFTS'])
      expect(proactiveSendBlocked(tool)).toBe(false)
  })

  test('the calendar is only read', () => {
    for (const tool of [
      'GOOGLECALENDAR_CREATE_EVENT',
      'GOOGLECALENDAR_UPDATE_EVENT',
      'GOOGLECALENDAR_PATCH_EVENT',
      'GOOGLECALENDAR_DELETE_EVENT',
      'GOOGLECALENDAR_QUICK_ADD',
      'GOOGLECALENDAR_REMOVE_ATTENDEE',
    ])
      expect(proactiveSendBlocked(tool)).toBe(true)
    for (const tool of [
      'GOOGLECALENDAR_EVENTS_LIST',
      'GOOGLECALENDAR_FIND_EVENT',
      'SLACK_SEND_MESSAGE',
    ])
      expect(proactiveSendBlocked(tool)).toBe(false)
  })
})
