import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  computerCategoryLabel,
  providerBadgeLabel,
  providerShareSummary,
} from './providerPresentation.ts'

test('providerBadgeLabel clearly identifies provider, source, and billing mode', () => {
  assert.equal(
    providerBadgeLabel({ provider: 'codex', scope: 'org', billingMode: 'subscription' }),
    'Codex · Org Shared (Subscription)',
  )
  assert.equal(
    providerBadgeLabel({ provider: 'codex', scope: 'personal', billingMode: 'subscription' }),
    'Codex · Personal (Subscription)',
  )
  assert.equal(
    providerBadgeLabel({ provider: 'openai-api', scope: 'org', billingMode: 'api_key' }),
    'OpenAI · Org Shared (API Key)',
  )
})

test('computerCategoryLabel uses canonical non-technical computer labels', () => {
  assert.equal(computerCategoryLabel({ refKind: 'vps_org' }), 'VPS (Team)')
  assert.equal(computerCategoryLabel({ refKind: 'vps_user_sandbox' }), 'My VPS Sandbox')
  assert.equal(computerCategoryLabel({ isThisComputer: true }), 'This computer')
  assert.equal(computerCategoryLabel({ isThisComputer: false }), 'Other computers')
})

test('providerShareSummary summarizes personal and org grants clearly', () => {
  assert.equal(providerShareSummary({ scope: 'personal' }), 'Only you')
  assert.equal(
    providerShareSummary({ scope: 'org', access: { everyone: true, userIds: [], managerIds: [] } }),
    'Everyone in team',
  )
  assert.equal(
    providerShareSummary({ scope: 'org', access: { everyone: false, userIds: ['u1'], managerIds: [] } }),
    'Shared with 1 member',
  )
  assert.equal(
    providerShareSummary({ scope: 'org', access: { everyone: false, userIds: [], managerIds: [] } }),
    'Owner & managers only',
  )
})
