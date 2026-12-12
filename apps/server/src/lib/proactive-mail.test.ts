import { createHmac } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { verifyComposioSignature } from '@/routes/composio-webhook'

import { meetingsSoon } from './proactive-calendar'
import { emailSummary, isCategoryMail, isNoiseMail } from './proactive-mail-events'

const secret = 'whsec_test'
const body = '{"type":"composio.trigger.message"}'
const now = Date.UTC(2026, 11, 12, 9, 0, 0)
const timestamp = String(now / 1000)
const sign = (key: string, ts = timestamp) => {
  const signed = `msg_1.${ts}.${body}`

  return `v1,${createHmac('sha256', key).update(signed).digest('base64')}`
}

describe('verifyComposioSignature', () => {
  test('accepts a valid signature', () => {
    expect(
      verifyComposioSignature(secret, { id: 'msg_1', timestamp, signature: sign(secret) }, body, now),
    ).toBe(true)
  })

  test('rejects a wrong secret, a changed body and a missing header', () => {
    expect(
      verifyComposioSignature(secret, { id: 'msg_1', timestamp, signature: sign('other') }, body, now),
    ).toBe(false)
    expect(
      verifyComposioSignature(secret, { id: 'msg_1', timestamp, signature: sign(secret) }, `${body} `, now),
    ).toBe(false)
    expect(verifyComposioSignature(secret, { id: 'msg_1', timestamp }, body, now)).toBe(false)
  })

  test('rejects a timestamp more than 5 minutes off', () => {
    const stale = String(now / 1000 - 301)

    expect(
      verifyComposioSignature(
        secret,
        { id: 'msg_1', timestamp: stale, signature: sign(secret, stale) },
        body,
        now,
      ),
    ).toBe(false)
  })

  test('accepts any matching v1 entry among several', () => {
    const signature = `v1,${Buffer.from('nope').toString('base64')} v2,abc ${sign(secret)}`

    expect(verifyComposioSignature(secret, { id: 'msg_1', timestamp, signature }, body, now)).toBe(true)
  })
})

describe('mail filtering', () => {
  test('skips spam and the user’s own mail; categories only pass a watch', () => {
    for (const label of ['SPAM', 'SENT'])
      expect(isNoiseMail({ label_ids: ['INBOX', label] })).toBe(true)
    for (const label of ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL'])
      expect(isCategoryMail({ label_ids: ['INBOX', label] })).toBe(true)
    expect(isNoiseMail({ label_ids: ['INBOX', 'UNREAD', 'IMPORTANT'] })).toBe(false)
    expect(isCategoryMail({ label_ids: ['INBOX', 'UNREAD', 'IMPORTANT'] })).toBe(false)
  })

  test('summary keeps sender, subject and a short snippet, not the body', () => {
    const summary = emailSummary({
      sender: 'Budi <budi@example.com>',
      subject: 'Draft bab 3',
      message_text: `Halo,\n\n${'x'.repeat(1000)}`,
    })

    expect(summary.startsWith('Email from Budi <budi@example.com>: "Draft bab 3" — Halo, x')).toBe(true)
    expect(summary.length).toBeLessThan(330)
  })
})

const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString()

describe('meetingsSoon', () => {
  const meeting = (id: string, minutes: number, extra: Record<string, unknown> = {}) => ({
    id,
    summary: id,
    start: { dateTime: at(minutes) },
    attendees: [{ self: true }, { self: false }],
    ...extra,
  })

  test('keeps meetings 25–40 minutes away that have other people or material', () => {
    const found = meetingsSoon(
      [
        meeting('soon', 30),
        meeting('too-early', 10),
        meeting('too-late', 45),
        meeting('alone', 30, { attendees: [{ self: true }] }),
        meeting('alone-with-notes', 30, { attendees: [], description: 'Agenda' }),
        meeting('cancelled', 30, { status: 'cancelled' }),
        { id: 'all-day', start: {}, attendees: [{ self: false }] },
      ],
      new Date(now),
    )

    expect(found.map((m) => m.id)).toEqual(['soon', 'alone-with-notes'])
    expect(found[0]?.others).toBe(1)
  })
})
