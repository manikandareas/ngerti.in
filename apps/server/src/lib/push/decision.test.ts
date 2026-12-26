import { expect, test } from 'bun:test'

import { collapseId, pushCategory, pushDecision } from './decision'
import type { InputRequest } from '@/lib/agent/db/pending-decision'

const now = Date.parse('2026-12-24T07:00:00Z')
const permission = (extra: object = {}) =>
  'data: ' +
  JSON.stringify({
    type: 'tool-approval-request',
    toolCallId: 't',
    approvalId: 'openab:w-1',
    ...extra,
  })

test('a command names only its wait and uses the registered deadline, including legacy frames', () => {
  const decision = pushDecision({ frames: [permission({ expiresAt: now + 480_000 })] }, null, now)
  expect(decision).toEqual({ kind: 'permission', id: 'w-1', expiresAt: '2026-12-24T07:08:00.000Z' })
  expect(pushCategory(decision)).toBe('NGERTIIN_PERMISSION')
  expect(collapseId('s', decision)).toBe('decision:w-1')
  expect(pushDecision({ frames: [permission()] }, null, now)?.expiresAt).toBe(
    '2026-12-24T07:02:00.000Z',
  )
  expect(pushDecision({ frames: [permission({ expiresAt: now })] }, null, now)).toBeUndefined()
  expect(pushDecision({ frames: [permission({ type: 'text-delta' })] }, null, now)).toBeUndefined()
  expect(
    pushDecision({ frames: [permission({ approvalId: 'other:x' })] }, null, now),
  ).toBeUndefined()
})

test('only a current, simple question gets a text action', () => {
  const ask = (extra: Partial<InputRequest>) =>
    pushDecision(
      { frames: [] },
      {
        userId: 'u',
        inputRequests: [
          {
            id: 'q',
            category: 'preference',
            question: 'What time?',
            askedAt: new Date(now),
            status: 'open',
            ...extra,
          },
        ],
      },
      now,
    )
  expect(ask({})).toEqual({ kind: 'question', id: 'q' })
  for (const extra of [
    { category: 'credential' },
    { secretName: 'KEY' },
    { category: 'integration' },
    { planId: 'p' },
    { fields: [{}] },
    { questions: [{}] },
    { multiSelect: true },
    { providers: ['google'] },
    { credentials: [{}] },
    { skillImport: {} },
    { snoozedUntil: new Date(now + 1000) },
    { id: 'website-sign-in' },
  ])
    expect(ask(extra as Partial<InputRequest>)).toBeUndefined()
})
