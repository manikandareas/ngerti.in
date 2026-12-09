import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  computerCategoryLabel,
  providerBadgeLabel,
  providerShareSummary,
  providersForRuntime,
} from './providerPresentation.ts'

test('providerBadgeLabel identifies provider and source of an API key', () => {
  assert.equal(
    providerBadgeLabel({ provider: 'openai-api', scope: 'org' }),
    'OpenAI · Org Shared (API Key)',
  )
  assert.equal(
    providerBadgeLabel({ provider: 'anthropic-api', scope: 'personal' }),
    'Anthropic · Personal (API Key)',
  )
})

test('computerCategoryLabel uses canonical non-technical computer labels', () => {
  assert.equal(computerCategoryLabel({ refKind: 'vps_org' }), 'VPS (Team)')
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

test('providersForRuntime offers only the API keys the agent can run, as the server checks', () => {
  const conn = (connectionId: string, extra: Record<string, unknown>) =>
    ({ connectionId, status: 'ready', backing: 'control_plane_proxy', ...extra }) as never
  const all = [
    conn('anthropic-key', { provider: 'anthropic-api', billingMode: 'api_key' }),
    conn('openai-key', { provider: 'openai-api', billingMode: 'api_key' }),
    conn('revoked', { provider: 'anthropic-api', billingMode: 'api_key', status: 'revoked' }),
  ]
  const ids = (runtime: { kind: 'managed' | 'local'; provider: string }) =>
    providersForRuntime(all, runtime as never).map((c) => c.connectionId)

  assert.deepEqual(ids({ kind: 'managed', provider: 'claude-code' }), ['anthropic-key'])
  assert.deepEqual(ids({ kind: 'managed', provider: 'codex' }), [])
  assert.deepEqual(ids({ kind: 'local', provider: 'claude-code' }), ['anthropic-key'])
})
