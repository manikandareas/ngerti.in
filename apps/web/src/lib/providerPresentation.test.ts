import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  boundApiKeyAgent,
  computerCategoryLabel,
  providerBadgeLabel,
  providerShareSummary,
  withApiKeyAgents,
} from './providerPresentation.ts'

test('an open Pi task keeps its runtime ID and uses only its saved key, even when the CLI is signed out', () => {
  const host = {
    id: 'host',
    kind: 'local',
    provider: 'pi',
    local: { online: false, signedIn: false, accountLabel: 'personal' },
  } as unknown as import('../types/runtime').RuntimeInstance
  const key = {
    provider: 'openai-api',
    status: 'ready',
    connectionId: 'selected',
    scope: 'personal',
    label: 'Work',
  } as import('../types/provider-connections').ProviderConnection
  const selected = boundApiKeyAgent(host, key)

  assert.equal(selected?.id, host.id)
  assert.equal(selected?.apiKeyOf?.connectionId, 'selected')
  assert.equal(selected?.local?.signedIn, true)
  assert.equal(selected?.local?.online, false)
  assert.equal(selected?.local?.accountLabel, undefined)
  assert.equal(host.local?.signedIn, false)
  assert.equal(boundApiKeyAgent(host, undefined), undefined)
  assert.equal(boundApiKeyAgent(host, { ...key, status: 'revoked' }), undefined)
  assert.equal(boundApiKeyAgent(host, { ...key, provider: 'muse-code' }), undefined)
})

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
    conn('disabled', { provider: 'muse-code', status: 'disabled' }),
    conn('missing key', { provider: 'muse-code', status: 'sign_in_required' }),
    conn('revoked', { provider: 'openai-api', status: 'revoked' }),
  ]
  const agents = [
    { id: 'org-pi', kind: 'external', provider: 'pi', label: 'Pi' },
    { id: 'mac-pi', kind: 'local', provider: 'pi', label: 'Pi', local: { signedIn: false } },
    { id: 'mac-claude', kind: 'local', provider: 'claude-code', label: 'Claude Code' },
    { id: 'mac-muse', kind: 'local', provider: 'muse-code', label: 'Muse Code' },
    { id: 'other-muse', kind: 'external', provider: 'muse-code', label: 'Unknown' },
  ] as never
  const listed = withApiKeyAgents(agents, keys)

  assert.deepEqual(
    listed.map((agent) => [agent.id, agent.label]),
    [
      ['org-pi#key:Anthropic Tim', 'Anthropic Tim'],
      ['mac-pi', 'Pi'],
      ['mac-pi#key:Anthropic Tim', 'Anthropic Tim'],
      ['mac-claude', 'Claude Code'],
      ['mac-muse#key:muse', 'muse'],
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
