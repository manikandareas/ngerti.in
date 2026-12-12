import { describe, expect, test } from 'bun:test'

import { watchFilterSchema, watchMatches, watchSeverity } from './proactive-watches'

describe('watch filters', () => {
  test('email matches every given field, case-insensitively', () => {
    const filter = watchFilterSchema.parse({ source: 'email', from: ['budi@example.com'], subjectContains: 'invoice' })
    const email = (from: string, subject: string) => ({
      kind: 'email_received' as const,
      match: { from, subject },
    })

    expect(watchMatches(filter, email('Budi <BUDI@example.com>', 'Re: Invoice March'))).toBe(true)
    expect(watchMatches(filter, email('Budi <budi@example.com>', 'Lunch'))).toBe(false)
    expect(watchMatches(filter, email('ani@example.com', 'Invoice'))).toBe(false)
  })

  test('card, goal and routine match by id; the source must fit the signal kind', () => {
    const card = watchFilterSchema.parse({ source: 'card', cardId: 'c1' })

    expect(watchMatches(card, { kind: 'card_changed_by_person', ref: { id: 'c1' } })).toBe(true)
    expect(watchMatches(card, { kind: 'card_changed_by_person', ref: { id: 'c2' } })).toBe(false)
    expect(watchMatches(card, { kind: 'goal_blocked', ref: { id: 'c1' } })).toBe(false)
    expect(
      watchMatches(watchFilterSchema.parse({ source: 'routine', triggerId: 't1' }), {
        kind: 'routine_failed',
        ref: { id: 't1' },
      }),
    ).toBe(true)
    expect(
      watchMatches(watchFilterSchema.parse({ source: 'meeting', titleContains: 'standup' }), {
        kind: 'meeting_soon',
        match: { title: 'Daily Standup' },
      }),
    ).toBe(true)
  })

  test('no free-form fields: unknown keys and sources are refused', () => {
    expect(watchFilterSchema.safeParse({ source: 'email', regex: '.*' }).success).toBe(false)
    expect(watchFilterSchema.safeParse({ source: 'website', url: 'https://x' }).success).toBe(false)
  })

  test('an alert watch acts as info until a person confirms it', () => {
    expect(watchSeverity({ severity: 'alert' })).toBe('info')
    expect(watchSeverity({ severity: 'alert', confirmedAt: new Date() })).toBe('alert')
    expect(watchSeverity({ severity: 'info', confirmedAt: new Date() })).toBe('info')
  })
})
