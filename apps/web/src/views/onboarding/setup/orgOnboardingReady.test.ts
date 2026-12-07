import { describe, expect, test } from 'bun:test'

import { hasReadyOrgVpsWorkspace, isOrgVpsWorkspaceReady } from './orgOnboardingReady'

import type { ProviderConnection } from '../../../types/provider-connections'
import type { RuntimeInstance } from '../../../types/runtime'

const orgRuntime: RuntimeInstance = {
  id: 'ext-codex-1',
  provider: 'codex',
  label: 'VPS (Team)',
  status: 'active',
  kind: 'external',
  createdAt: '2026-12-07T00:00:00.000Z',
}

const orgProvider: ProviderConnection = {
  connectionId: 'conn-1',
  teamId: 'team-1',
  ownerId: 'admin-1',
  scope: 'org',
  provider: 'codex',
  billingMode: 'subscription',
  backing: 'vps_org_slot',
  label: 'Team Codex',
  status: 'ready',
  hasSecret: false,
  canManage: false,
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
}

describe('zero-install org member onboarding (P1.4)', () => {
  test('returns true when an active Org VPS runtime and a ready Org provider are available', () => {
    expect(isOrgVpsWorkspaceReady([orgRuntime], [orgProvider])).toBe(true)
  })

  test('returns false when the Org VPS runtime is not ready or only local runtimes exist', () => {
    expect(isOrgVpsWorkspaceReady([{ ...orgRuntime, notReady: true }], [orgProvider])).toBe(false)
    expect(isOrgVpsWorkspaceReady([{ ...orgRuntime, kind: 'local' }], [orgProvider])).toBe(false)
  })

  test('returns false when no granted ready Org provider exists', () => {
    expect(
      isOrgVpsWorkspaceReady([orgRuntime], [{ ...orgProvider, status: 'sign_in_required' }]),
    ).toBe(false)
    expect(
      isOrgVpsWorkspaceReady([orgRuntime], [{ ...orgProvider, scope: 'personal' }]),
    ).toBe(false)
  })

  test('hasReadyOrgVpsWorkspace fails closed on API error', async () => {
    const ready = await hasReadyOrgVpsWorkspace('team-1', {
      listRuntimes: async () => [orgRuntime],
      listProviders: async () => [orgProvider],
    })

    expect(ready).toBe(true)

    const failed = await hasReadyOrgVpsWorkspace('team-1', {
      listRuntimes: async () => {
        throw new Error('network error')
      },
      listProviders: async () => [orgProvider],
    })

    expect(failed).toBe(false)
  })
})
