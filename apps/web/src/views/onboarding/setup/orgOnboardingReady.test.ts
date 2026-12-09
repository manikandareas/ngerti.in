import { describe, expect, test } from 'bun:test'

import { hasReadyOrgVpsWorkspace, isOrgVpsWorkspaceReady } from './orgOnboardingReady'

import type { RuntimeInstance } from '../../../types/runtime'

const orgRuntime: RuntimeInstance = {
  id: 'ext-codex-1',
  provider: 'codex',
  label: 'VPS (Team)',
  status: 'active',
  kind: 'external',
  createdAt: '2026-12-07T00:00:00.000Z',
}

describe('zero-install org member onboarding (P1.4)', () => {
  test('returns true when an active Org VPS runtime is available', () => {
    expect(isOrgVpsWorkspaceReady([orgRuntime])).toBe(true)
  })

  test('returns false when the Org VPS runtime is not ready or only local runtimes exist', () => {
    expect(isOrgVpsWorkspaceReady([{ ...orgRuntime, notReady: true }])).toBe(false)
    expect(isOrgVpsWorkspaceReady([{ ...orgRuntime, kind: 'local' }])).toBe(false)
  })

  test('hasReadyOrgVpsWorkspace fails closed on API error', async () => {
    const ready = await hasReadyOrgVpsWorkspace('team-1', {
      listRuntimes: async () => [orgRuntime],
    })

    expect(ready).toBe(true)

    const failed = await hasReadyOrgVpsWorkspace('team-1', {
      listRuntimes: async () => {
        throw new Error('network error')
      },
    })

    expect(failed).toBe(false)
  })
})
