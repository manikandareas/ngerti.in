import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  computerCategoryLabel,
  providerBadgeLabel,
  providerShareSummary,
  withApiKeyAgents,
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

test('withApiKeyAgents lists each API key by its name on every Pi, never the team Pi itself', () => {
  const conn = (connectionId: string, extra: Record<string, unknown>) =>
    ({ connectionId, label: connectionId, scope: 'org', status: 'ready', ...extra }) as never
  const keys = [
    conn('Anthropic Tim', { provider: 'anthropic-api' }),
    conn('muse', { provider: 'muse-code' }),
    conn('revoked', { provider: 'openai-api', status: 'revoked' }),
  ]
  const agents = [
    { id: 'org-pi', kind: 'external', provider: 'pi', label: 'Pi' },
    { id: 'mac-pi', kind: 'local', provider: 'pi', label: 'Pi', local: { signedIn: false } },
    { id: 'mac-claude', kind: 'local', provider: 'claude-code', label: 'Claude Code' },
  ] as never
  const listed = withApiKeyAgents(agents, keys)

  assert.deepEqual(
    listed.map((agent) => [agent.id, agent.label]),
    [
      ['org-pi#key:Anthropic Tim', 'Anthropic Tim'],
      ['mac-pi', 'Pi'],
      ['mac-pi#key:Anthropic Tim', 'Anthropic Tim'],
      ['mac-claude', 'Claude Code'],
    ],
  )
  assert.deepEqual(listed[0]!.apiKeyOf, {
    runtimeId: 'org-pi',
    connectionId: 'Anthropic Tim',
    scope: 'org',
  })
  // The key needs no sign-in on a computer whose own Pi is signed out.
  assert.equal(listed[2]!.local?.signedIn, true)
})
