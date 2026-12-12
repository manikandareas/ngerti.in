import { describe, expect, test } from 'bun:test'

import {
  decideReport,
  localClock,
  nextActiveSlot,
  nextProactiveState,
  proactiveSendBlocked,
  proactiveTurnContext,
  withinActiveHours,
} from './proactive'

import type { ProactiveReport, ProactiveState } from './proactive'

const zone = 'Asia/Jakarta' // UTC+7, no DST
const hours = { from: 8, until: 21 }
const at = (local: string) => new Date(`${local}+07:00`)
const base: ProactiveState = { activeHours: hours }
const normal: ProactiveReport = {
  priority: 'normal',
  topic_key: 'research:ch3',
  summary: 'Outline ready',
}
const urgent: ProactiveReport = {
  priority: 'urgent',
  topic_key: 'incident:api',
  summary: 'API down',
}

function decide(state: ProactiveState, report: ProactiveReport, now: Date) {
  return decideReport(state, report, now, localClock(now, zone))
}
function apply(state: ProactiveState, report: ProactiveReport, now: Date) {
  const clock = localClock(now, zone)

  return nextProactiveState(state, decideReport(state, report, now, clock), report, now, clock)
}

describe('active hours', () => {
  test('boundaries in Asia/Jakarta', () => {
    expect(withinActiveHours(localClock(at('2026-12-11T07:59:00'), zone), hours)).toBe(false)
    expect(withinActiveHours(localClock(at('2026-12-11T08:00:00'), zone), hours)).toBe(true)
    expect(withinActiveHours(localClock(at('2026-12-11T20:59:00'), zone), hours)).toBe(true)
    expect(withinActiveHours(localClock(at('2026-12-11T21:00:00'), zone), hours)).toBe(false)
    expect(localClock(at('2026-12-11T23:30:00'), zone).day).toBe('2026-12-11')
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

describe('decideReport', () => {
  const night = at('2026-12-11T02:00:00')
  const noon = at('2026-12-11T12:00:00')

  test('urgent bypasses hours and budget', () => {
    const spent: ProactiveState = { ...base, day: { day: '2026-12-11', checks: 5, normal: 3 } }

    expect(decide(spent, urgent, night).action).toBe('deliver')
  })
  test('urgent repeat needs a change; within 30 min only worse/resolved', () => {
    const once = apply(base, urgent, night)
    const soon = new Date(night.getTime() + 10 * 60_000)

    expect(decide(once, urgent, soon).action).toBe('reject')
    expect(decide(once, { ...urgent, change: 'new_info' }, soon).action).toBe('reject')
    expect(decide(once, { ...urgent, change: 'resolved' }, soon).action).toBe('deliver')
    const later = new Date(night.getTime() + 40 * 60_000)

    expect(decide(once, { ...urgent, change: 'new_info' }, later).action).toBe('deliver')
  })
  test('normal outside hours, over budget and duplicate topic are queued', () => {
    expect(decide(base, normal, night).action).toBe('queue')
    const spent: ProactiveState = { ...base, day: { day: '2026-12-11', checks: 1, normal: 3 } }

    expect(decide(spent, normal, noon).action).toBe('queue')
    const sent = apply(base, normal, noon)

    expect(decide(sent, normal, new Date(noon.getTime() + 3600_000)).action).toBe('queue')
    expect(
      decide(sent, { ...normal, change: 'new_info' }, new Date(noon.getTime() + 3600_000)).action,
    ).toBe('deliver')
  })
  test('digest is always queued; the digest topic delivers once and clears the queue', () => {
    const queued = apply(base, { ...normal, priority: 'digest' }, noon)

    expect(queued.digest).toHaveLength(1)
    const digest = { ...normal, topic_key: 'digest:2026-12-11' }
    const sent = apply(queued, digest, noon)

    expect(sent.digest).toEqual([])
    expect(decide(sent, digest, noon).action).toBe('reject')
  })
  test('a topic marked not urgent is treated as normal', () => {
    const marked: ProactiveState = { ...base, notUrgent: [{ key: urgent.topic_key, at: night }] }

    expect(decide(marked, urgent, night)).toEqual({
      action: 'queue',
      reason: 'outside_active_hours',
    })
    const sent = apply(marked, urgent, noon)

    expect(sent.topics?.at(-1)?.priority).toBe('normal')
    expect(sent.day?.normal).toBe(1)
  })
  test('manual runs are never gated', () => {
    expect(decideReport(base, normal, night, localClock(night, zone), true).action).toBe('deliver')
  })
})

describe('nextProactiveState', () => {
  test('day counters reset and queues are capped', () => {
    let state: ProactiveState = { ...base, day: { day: '2026-12-10', checks: 9, normal: 3 } }
    const noon = at('2026-12-11T12:00:00')

    state = apply(state, normal, noon)
    expect(state.day).toEqual({ day: '2026-12-11', checks: 0, normal: 1 })
    for (let i = 0; i < 30; i++)
      state = apply(state, { ...normal, priority: 'digest', summary: String(i) }, noon)
    expect(state.digest).toHaveLength(20)
    expect(state.digest?.at(-1)?.text).toBe('29')
    // One urgent per day stays under the daily cap, so every report is recorded.
    for (let i = 0; i < 60; i++)
      state = apply(
        state,
        { ...urgent, topic_key: `t${String(i)}` },
        new Date(noon.getTime() + i * 86_400_000),
      )
    expect(state.topics).toHaveLength(50)
    const capped: ProactiveState = {
      ...base,
      day: { day: '2026-12-11', checks: 1, normal: 0, urgent: 6 },
    }

    expect(decide(capped, urgent, noon).action).toBe('queue')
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
