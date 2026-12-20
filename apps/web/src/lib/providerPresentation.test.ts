import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatEligibility } from '../../../server/src/lib/claude-code-preview/chat-eligibility.ts'
import { matrix, personal } from '../../../server/src/lib/test/chat-eligibility-fixtures.ts'

import {
  boundApiKeyAgent,
  computerCategoryLabel,
  providerBadgeLabel,
  providerBillingBadge,
  providerShareSummary,
  chatAccounts,
} from './providerPresentation.ts'

import type { RuntimeInstance } from '../types/runtime'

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

test('a private VPS keeps personal logins separate from the selected API key', () => {
  const host = {
    ...personal,
    provider: 'codex',
    local: {
      ownerUserId: 'user',
      deviceId: 'host',
      deviceLabel: 'Cloud computer',
      signedIn: true,
      box: { provider: 'docker' },
    },
    ref: { kind: 'vps_org', provider: 'codex' },
    chat: { privateComputer: true, keys: [] },
  } satisfies RuntimeInstance
  const key = { runtimeId: host.id, connectionId: 'key', scope: 'org' } as const
  const shared = { ...host, chat: { privateComputer: false, keys: [] } }

  assert.equal(providerBillingBadge(host), 'Personal (Subscription)')
  assert.equal(providerBillingBadge(shared), 'Org Shared (Subscription)')
  assert.equal(
    providerBillingBadge({ ...host, provider: 'pi', apiKeyOf: key }),
    'Org Shared (API Key)',
  )
  assert.equal(
    providerBillingBadge({ ...shared, provider: 'pi', apiKeyOf: { ...key, scope: 'personal' } }),
    'Personal (API Key)',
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
    providerShareSummary({
      scope: 'org',
      access: { everyone: false, userIds: ['u1'], managerIds: [] },
    }),
    'Shared with 1 member',
  )
  assert.equal(
    providerShareSummary({
      scope: 'org',
      access: { everyone: false, userIds: [], managerIds: [] },
    }),
    'Owner & managers only',
  )
})

test('a private chat requires an attested private computer', () => {
  const team = { id: 'team', kind: 'external', provider: 'pi' } as const
  assert.deepEqual(chatAccounts([team as never], 'private'), [])
  assert.deepEqual(chatAccounts([team as never], 'workspace'), [])
})

for (const [index, [hosts, sources, workspace, dm]] of matrix.entries()) {
  test(`catalog ${index + 1}: server and account picker agree across scopes`, () => {
    const catalog = hosts.map((host) => ({ ...host, chat: chatEligibility(host, sources) }))
    const choices = chatAccounts(catalog, 'workspace')
    assert.deepEqual(
      choices.map((item) => item.id),
      workspace,
    )
    assert.deepEqual(
      chatAccounts(catalog, 'private').map((item) => item.id),
      dm,
    )
    if (hosts.includes(personal)) {
      assert.notEqual(choices[0]?.label, choices[1]?.label)
      assert.equal(choices[1]?.apiKeyOf?.runtimeId, 'local-pi')
      assert.equal(choices[1]?.apiKeyOf?.connectionId, 'key')
    }
  })
}
