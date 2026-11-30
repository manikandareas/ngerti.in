import assert from 'node:assert/strict'
import test from 'node:test'

import {
  conversationActivityBadges,
  conversationReadOnlyLabel,
} from './conversationActivityBadges.ts'

test('ordinary Ngertiin conversations have no badge', () => {
  assert.deepEqual(conversationActivityBadges({ origin: 'ngertiin', linkedSlackThread: false }), [])
})

test('Slack-originated conversations have a Slack badge', () => {
  assert.deepEqual(conversationActivityBadges({ origin: 'slack', linkedSlackThread: true }), [
    { kind: 'slack', label: 'Slack', description: 'Started from Slack' },
  ])
})

test('scheduled conversations have a Routine badge', () => {
  assert.deepEqual(conversationActivityBadges({ origin: 'trigger', linkedSlackThread: false }), [
    {
      kind: 'trigger',
      label: 'Routine',
      description: 'Started automatically by a Routine',
    },
  ])
})

test('trigger conversations linked to Slack show both badges', () => {
  assert.deepEqual(conversationActivityBadges({ origin: 'trigger', linkedSlackThread: true }), [
    {
      kind: 'trigger',
      label: 'Routine',
      description: 'Started automatically by a Routine',
    },
    { kind: 'slack', label: 'Slack', description: 'Linked to a Slack thread' },
  ])
})

test('unknown Slack-linked conversations still show their Slack association', () => {
  assert.deepEqual(conversationActivityBadges({ origin: 'unknown', linkedSlackThread: true }), [
    { kind: 'slack', label: 'Slack', description: 'Linked to a Slack thread' },
  ])
})

test('read-only copy explains trigger and Slack context', () => {
  // Read-only + thread = a non-owner viewer; their reply surface is the thread.
  assert.equal(
    conversationReadOnlyLabel({ origin: 'trigger', linkedSlackThread: true }, true),
    'Routine investigation · reply in the Slack thread',
  )
  assert.equal(
    conversationReadOnlyLabel({ origin: 'slack', linkedSlackThread: true }, true),
    'Slack conversation · reply in the Slack thread',
  )
})

test('read-only copy does not promise a Slack action without a thread link', () => {
  assert.equal(
    conversationReadOnlyLabel({ origin: 'slack', linkedSlackThread: true }, false),
    'Slack conversation · view-only',
  )
  assert.equal(
    conversationReadOnlyLabel({ origin: 'trigger', linkedSlackThread: true }, false),
    'Routine investigation · view-only',
  )
})

test('read-only copy falls back safely for ordinary shared conversations', () => {
  assert.equal(
    conversationReadOnlyLabel({ origin: 'ngertiin', linkedSlackThread: false }, false),
    'Shared · view-only',
  )
})
