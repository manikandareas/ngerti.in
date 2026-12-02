import assert from 'node:assert/strict'
import { test } from 'node:test'
import { navigationFromMentionTarget } from './mentionNavigation.ts'

test('historical provider mentions no longer open native management pages', () => {
  assert.equal(navigationFromMentionTarget({ type: 'github-pr', teamId: 'team1', installationId: '123', owner: 'acme', repo: 'project', number: '42' }), null)
})

test('conversation mentions stay navigable', () => {
  assert.equal(navigationFromMentionTarget({ type: 'agent-session', teamId: 'team1', sessionId: 'sess-1' })?.agentSessionId, 'sess-1')
})
