import assert from 'node:assert/strict'
import { test } from 'node:test'

import { freshMentions, rememberMentionIds } from './mentionNotice.ts'

import type { ChannelMention } from '../../api/agent-types'

const mention = (messageId: string): ChannelMention => ({
  channelId: 'c',
  title: 'Plan',
  messageId,
  at: '2026-11-04T00:00:00.000Z',
  sender: { type: 'user', id: 'u', name: 'Matthew' },
  text: '@Daniel Hi',
})

test('what the first load finds was already there, so nothing is announced', () => {
  assert.deepEqual(freshMentions(null, [mention('m1')]), [])
})

test('a mention that was not there before is announced, once', () => {
  assert.deepEqual(freshMentions(new Set(['m1']), [mention('m1'), mention('m2')]), [mention('m2')])
  assert.deepEqual(freshMentions(new Set(['m1', 'm2']), [mention('m2')]), [])
})

test('cleared mention history is bounded while every current Inbox mention is remembered', () => {
  const history = new Set(Array.from({ length: 700 }, (_, i) => `old-${i}`))
  const current = [mention('m1'), mention('m2')]
  const seen = rememberMentionIds(history, current)

  assert.equal(seen.size, 502)
  assert.equal(seen.has('old-0'), false)
  assert.equal(seen.has('old-699'), true)
  assert.deepEqual(freshMentions(seen, current), [])
})
