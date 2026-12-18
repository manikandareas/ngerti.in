import assert from 'node:assert/strict'
import { test } from 'node:test'

import { needsTeamGoogleClient } from './personalConnectorOpens.ts'

test('Marketplace keeps GitHub and configured Google accounts independent of admin setup', () => {
  assert.equal(needsTeamGoogleClient('github', null), false)
  assert.equal(needsTeamGoogleClient('gmail', { clientId: 'c1', composio: false }), false)
  assert.equal(needsTeamGoogleClient('google-drive', { clientId: null, composio: true }), false)
})

test('Google needs an administrator only when neither account method is available', () => {
  assert.equal(needsTeamGoogleClient('google-calendar', { clientId: null, composio: false }), true)
  assert.equal(needsTeamGoogleClient('linear', { clientId: null, composio: false }), false)
})
