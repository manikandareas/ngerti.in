import { expect, test } from 'bun:test'

import { providerModelAllowed, supportedPiModels } from '@/lib/agent/providers/pi-models'
import { isPrivateComputer } from '@/lib/agent/devices/box-access'
import { team, personal, claude, key, custom, matrix } from '@/lib/test/chat-eligibility-fixtures'
import { chatBlock, chatEligibility } from './chat-eligibility'
import type { AgentDevice } from '@/lib/agent/devices/store'

test('account choices disclose only the selected connection metadata', () => {
  for (const [hosts, sources] of matrix) {
    for (const host of hosts) {
      const choices = chatEligibility(host, sources)

      expect(JSON.stringify(choices)).not.toContain('not-for-the-client')
    }
  }
  expect(chatEligibility(personal, [key]).keys).toEqual([
    {
      connectionId: 'key',
      label: 'Work',
      scope: 'org',
      revision: new Date(0).toISOString(),
    },
  ])
})

test('explicit reasons for every blocked source and destination', () => {
  expect(chatBlock(team, 'workspace')).toBe('key_required')
  expect(chatBlock(team, 'private', key)).toBe('private_computer_required')
  expect(chatBlock(claude, 'private', key)).toBe('unsupported')
  expect(chatBlock(personal, 'private')).toBe('sign_in_required')
  expect(chatBlock({ ...team, status: 'disabled' }, 'workspace', key)).toBe('disabled')
  expect(chatBlock({ ...team, notReady: true }, 'workspace', key)).toBe('offline')
  expect(chatBlock(team, 'workspace', { ...key, canUse: false })).toBe('access_denied')
  expect(
    chatBlock(team, 'workspace', {
      ...key,
      connection: { ...key.connection, encryptedSecret: undefined },
    }),
  ).toBe('key_unavailable')
  expect(chatBlock(team, 'workspace', custom)).toBe('models_required')
  expect(
    chatBlock(personal, 'private', {
      ...custom,
      connection: { ...custom.connection, limits: { allowedModels: ['x'] } },
    }),
  ).toBeUndefined()
  expect(
    chatBlock(team, 'workspace', { ...key, connection: { ...key.connection, scope: 'personal' } }),
  ).toBe('private_computer_required')
  expect(
    chatBlock(
      { ...claude, local: { ...claude.local!, credentialExpiresAt: new Date(0).toISOString() } },
      'private',
    ),
  ).toBe('sign_in_required')
})

test('a grant or manager in any team disqualifies a private computer, including a Box', () => {
  const device = {
    userId: 'user',
    box: { provider: 'docker', createdBy: 'user', teamId: 'a' },
  } as AgentDevice

  expect(isPrivateComputer(device, 'user')).toBe(true)
  expect(isPrivateComputer(device, 'other')).toBe(false)
  const grant = { teamId: 'b', everyone: false, userIds: [], managerIds: [] }

  for (const access of [{ everyone: true }, { managerIds: ['other'] }, { userIds: ['other'] }]) {
    expect(isPrivateComputer({ ...device, access: [{ ...grant, ...access }] }, 'user')).toBe(false)
  }
  expect(isPrivateComputer({ ...device, box: undefined, mode: 'bridge' }, 'user')).toBe(false)
})

test('Pi checks the installed provider catalog before a grant can start a private chat', () => {
  const proxyModels = ['anthropic/claude-sonnet-4-6', 'openai/gpt-4o-mini']
  const host = { ...personal, proxyModels }
  const allowed = ['claude-sonnet-4-5']
  const connection = { ...key.connection, provider: 'anthropic-api' as const, limits: { allowedModels: allowed } }
  const grant = { canUse: true, connection }

  expect(chatBlock(host, 'private', grant)).toBe('model_unavailable')
  expect(chatBlock({ ...team, proxyModels }, 'workspace', grant)).toBe('model_unavailable')
  expect(chatBlock({ ...team, proxyModels: [] }, 'workspace', grant)).toBe('catalog_unavailable')
  expect(chatEligibility(host, [grant]).keys[0]?.blocked).toBe('model_unavailable')
  allowed.push('claude-sonnet-4-6')
  expect(chatBlock(host, 'private', grant)).toBeUndefined()
  expect(supportedPiModels(connection.provider, allowed, proxyModels)).toEqual(['claude-sonnet-4-6'])
  expect(providerModelAllowed(connection, 'anthropic/claude-sonnet-4-5', proxyModels)).toBe(false)
  expect(providerModelAllowed(connection, 'anthropic/claude-sonnet-4-6', proxyModels)).toBe(true)
  expect(providerModelAllowed(connection, 'openai/gpt-4o-mini', proxyModels)).toBe(false)
  expect(supportedPiModels('custom-openai', ['lab/model'], proxyModels)).toEqual(['lab/model'])
})
