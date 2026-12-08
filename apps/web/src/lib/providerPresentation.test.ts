import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  computerCategoryLabel,
  providerBadgeLabel,
  providerShareSummary,
  providersForRuntime,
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

test('providersForRuntime offers only connections the agent can run, as the server checks', () => {
  const conn = (connectionId: string, extra: Record<string, unknown>) =>
    ({ connectionId, status: 'ready', backing: 'vps_org_slot', ...extra }) as never
  const all = [
    conn('codex-sub', { provider: 'codex', billingMode: 'subscription' }),
    conn('claude-sub', { provider: 'claude-code', billingMode: 'subscription' }),
    conn('anthropic-key', { provider: 'anthropic-api', billingMode: 'api_key' }),
    conn('openai-key', { provider: 'openai-api', billingMode: 'api_key' }),
    conn('revoked', { provider: 'claude-code', billingMode: 'subscription', status: 'revoked' }),
    conn('mac-only', { provider: 'claude-code', billingMode: 'subscription', backing: 'local_device' }),
  ]
  const ids = (runtime: { kind: 'managed' | 'local'; provider: string }) =>
    providersForRuntime(all, runtime as never).map((c) => c.connectionId)

  assert.deepEqual(ids({ kind: 'managed', provider: 'claude-code' }), ['claude-sub', 'anthropic-key'])
  assert.deepEqual(ids({ kind: 'managed', provider: 'codex' }), ['codex-sub'])
  assert.deepEqual(ids({ kind: 'local', provider: 'claude-code' }), [
    'claude-sub',
    'anthropic-key',
    'mac-only',
  ])
})
