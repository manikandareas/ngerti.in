import { expect, test } from 'bun:test'
import { attemptReply } from './attempt-results'

test('a failed or stopped model never presents partial output as a comparison result', () => {
  for (const reason of ['cancelled', 'error', 'timeout']) {
    const reply = attemptReply([
      { type: 'text', text: 'partial' },
      { type: 'turn-interrupted', reason, message: 'private diagnostics' },
    ])

    expect(reply).toEqual({ outcome: reason === 'cancelled' ? 'stopped' : 'failed' })
  }
})

test('the comparison includes only final text and settles even without a text reply', () => {
  expect(attemptReply([{ type: 'tool-write' }])).toEqual({ outcome: 'completed', result: '' })
  expect(
    attemptReply([
      { type: 'text', phase: 'commentary', text: 'progress' },
      { type: 'text', text: 'answer' },
    ]),
  ).toEqual({ outcome: 'completed', result: 'answer' })
})
