import { beforeEach, describe, expect, test } from 'bun:test'

import {
  localRuntimeId,
  orgSlotSandboxKey,
  userSandboxRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { assertCreateProviderAllowed } from '@/routes/agent/routes-providers-helpers'

import {
  markProviderSlotRateLimited,
  offboardMemberProvidersAndSandbox,
  prepareProviderTurnDispatch,
  providerConnectionRuntimeId,
  resetProviderSlotStateForTest,
  startProviderConnectionLogin,
} from './index'

import type { ProviderAccessDeps } from './access'
import type { ProviderAuditEntry } from './audit'
import type { ProviderLoginDeps } from './provider-login'
import type { ProviderConnection } from './types'

const TEAM_ID = '69e989027ab63e8d6a0ffcb6'

function makeConnection(overrides: Partial<ProviderConnection>): ProviderConnection {
  const now = new Date()

  return {
    connectionId: 'conn-personal-1',
    teamId: TEAM_ID,
    ownerId: 'user-a',
    scope: 'personal',
    provider: 'codex',
    billingMode: 'subscription',
    backing: 'vps_user_sandbox',
    label: 'User A Personal Codex',
    status: 'ready',
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('Personal BYOK Providers, no-fallback quota enforcement, and org offboarding (P3.2)', () => {
  beforeEach(() => {
    resetProviderSlotStateForTest()
  })

  test('enforces valid scope/billingMode/backing combinations on creation', () => {
    // Valid personal combinations: vps_user_sandbox, control_plane_proxy, local_device.
    expect(() =>
      assertCreateProviderAllowed(
        {
          scope: 'personal',
          provider: 'codex',
          billingMode: 'subscription',
          backing: 'vps_user_sandbox',
          label: 'My Codex Sandbox',
        },
        'EDITOR',
      ),
    ).not.toThrow()
    expect(() =>
      assertCreateProviderAllowed(
        {
          scope: 'personal',
          provider: 'codex',
          billingMode: 'subscription',
          backing: 'local_device',
          label: 'My Local Codex',
        },
        'EDITOR',
      ),
    ).not.toThrow()
    expect(() =>
      assertCreateProviderAllowed(
        {
          scope: 'personal',
          provider: 'openai-api',
          billingMode: 'api_key',
          backing: 'control_plane_proxy',
          label: 'My OpenAI Key',
          apiKey: 'sk-personal',
        },
        'EDITOR',
      ),
    ).not.toThrow()

    // Forbidden: personal connection on shared Org VPS slot.
    expect(() =>
      assertCreateProviderAllowed(
        {
          scope: 'personal',
          provider: 'codex',
          billingMode: 'subscription',
          backing: 'vps_org_slot',
          label: 'Illegal Org Slot',
        },
        'ADMINISTRATOR',
      ),
    ).toThrow(/cannot use the shared Org VPS slot/i)

    // Forbidden: org connection on per-user sandbox or local device.
    expect(() =>
      assertCreateProviderAllowed(
        {
          scope: 'org',
          provider: 'codex',
          billingMode: 'subscription',
          backing: 'vps_user_sandbox',
          label: 'Illegal Org Sandbox',
        },
        'ADMINISTRATOR',
      ),
    ).toThrow(/cannot use a personal sandbox or local device/i)
  })

  test('isolates personal VPS subscription turns to owner sandbox and blocks shared Org runtime or cross-user use', async () => {
    const personal = makeConnection({
      connectionId: 'conn-personal-codex',
      ownerId: 'user-a',
      scope: 'personal',
      backing: 'vps_user_sandbox',
    })
    const accessDeps: ProviderAccessDeps = {
      getRole: async (actorId) => (actorId === 'admin-1' ? 'ADMINISTRATOR' : 'EDITOR'),
      findConnection: async () => personal,
      listTeamConnections: async () => [personal],
    }

    // Even a team admin cannot use User A's personal provider.
    await expect(
      prepareProviderTurnDispatch({
        actorId: 'admin-1',
        teamId: TEAM_ID,
        connectionId: personal.connectionId,
        runId: 'run-admin',
        backendBaseUrl: 'http://backend:3000',
        accessDeps,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'provider_not_found' })

    // Personal subscription cannot be dispatched on shared Org VPS Runtime.
    await expect(
      prepareProviderTurnDispatch({
        actorId: 'user-a',
        teamId: TEAM_ID,
        connectionId: personal.connectionId,
        runId: 'run-org-target',
        backendBaseUrl: 'http://backend:3000',
        targetRuntimeId: 'org-vps-runtime-1',
        accessDeps,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'provider_sandbox_isolation_required' })

    // Succeeds on User A's own isolated VPS sandbox and touches sandbox activity.
    let touched = false
    const prepared = await prepareProviderTurnDispatch({
      actorId: 'user-a',
      teamId: TEAM_ID,
      connectionId: personal.connectionId,
      runId: 'run-own-sandbox',
      backendBaseUrl: 'http://backend:3000',
      targetRuntimeId: userSandboxRuntimeId(TEAM_ID, 'user-a', 'codex'),
      accessDeps,
      touchSandbox: async (teamId, userId) => {
        touched = teamId === TEAM_ID && userId === 'user-a'
      },
    })

    expect(prepared.adapterEnv.NGERTIIN_PROVIDER_CONNECTION_ID).toBe(personal.connectionId)
    expect(prepared.adapterEnv.NGERTIIN_PROVIDER_SCOPE).toBe('personal')
    expect(touched).toBe(true)
    prepared.release()
  })

  test('runs each org subscription in its own container, never on the shared runtime or another slot', async () => {
    const slotA = makeConnection({
      connectionId: 'conn-org-a',
      ownerId: 'admin-1',
      scope: 'org',
      backing: 'vps_org_slot',
      access: { everyone: false, userIds: ['user-b'], managerIds: [] },
    })
    const accessDeps: ProviderAccessDeps = {
      getRole: async (actorId) => (actorId === 'admin-1' ? 'ADMINISTRATOR' : 'EDITOR'),
      findConnection: async () => slotA,
      listTeamConnections: async () => [slotA],
    }
    const ownRuntime = providerConnectionRuntimeId(TEAM_ID, slotA)
    const base = {
      actorId: 'user-b',
      teamId: TEAM_ID,
      connectionId: slotA.connectionId,
      backendBaseUrl: 'http://backend:3000',
      accessDeps,
    }

    expect(ownRuntime).toBe(userSandboxRuntimeId(TEAM_ID, orgSlotSandboxKey('conn-org-a'), 'codex'))
    for (const targetRuntimeId of [
      'org-vps-runtime-1',
      userSandboxRuntimeId(TEAM_ID, orgSlotSandboxKey('conn-org-b'), 'codex'),
      userSandboxRuntimeId(TEAM_ID, 'user-b', 'codex'),
    ]) {
      await expect(
        prepareProviderTurnDispatch({ ...base, runId: `run-${targetRuntimeId}`, targetRuntimeId }),
      ).rejects.toMatchObject({ status: 403, code: 'provider_slot_isolation_required' })
    }

    let touchedKey = ''
    const prepared = await prepareProviderTurnDispatch({
      ...base,
      runId: 'run-own-slot',
      targetRuntimeId: ownRuntime,
      touchSandbox: async (_teamId, key) => {
        touchedKey = key
      },
    })

    // The slot owns its container: sign-in and turns share the container's own home.
    expect(prepared.adapterEnv.NGERTIIN_PROVIDER_CONNECTION_ID).toBeUndefined()
    expect(touchedKey).toBe(orgSlotSandboxKey('conn-org-a'))
    prepared.release()

    // Member C has no grant.
    await expect(
      prepareProviderTurnDispatch({ ...base, actorId: 'user-c', runId: 'run-c', targetRuntimeId: ownRuntime }),
    ).rejects.toMatchObject({ status: 404 })
  })

  test('enforces zero-trust local_device parity: rejects VPS login relay and VPS runtime dispatch', async () => {
    const localPersonal = makeConnection({
      connectionId: 'conn-local-mac',
      ownerId: 'user-a',
      scope: 'personal',
      backing: 'local_device',
    })
    const accessDeps: ProviderAccessDeps = {
      getRole: async () => 'EDITOR',
      findConnection: async () => localPersonal,
      listTeamConnections: async () => [localPersonal],
    }

    const loginDeps: ProviderLoginDeps = {
      access: accessDeps,
      updateConnection: async () => localPersonal,
      recordAudit: async () => {},
      driver: {
        resolveHost: async () => ({ hostId: 'should-not-run' }),
        run: async () => {},
      },
    }

    await expect(
      startProviderConnectionLogin(TEAM_ID, localPersonal.connectionId, 'user-a', loginDeps),
    ).rejects.toMatchObject({ status: 400, code: 'provider_login_local_only' })

    await expect(
      prepareProviderTurnDispatch({
        actorId: 'user-a',
        teamId: TEAM_ID,
        connectionId: localPersonal.connectionId,
        runId: 'run-vps',
        backendBaseUrl: 'http://backend:3000',
        targetRuntimeId: userSandboxRuntimeId(TEAM_ID, 'user-a', 'codex'),
        accessDeps,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'provider_local_device_required' })

    // On the owner's Mac it uses the Mac's own sign-in: no VPS slot is named.
    const local = await prepareProviderTurnDispatch({
      actorId: 'user-a',
      teamId: TEAM_ID,
      connectionId: localPersonal.connectionId,
      runId: 'run-mac',
      backendBaseUrl: 'http://backend:3000',
      targetRuntimeId: localRuntimeId({ userId: 'user-a', deviceId: 'mac-1', provider: 'claude-code' }),
      accessDeps,
    })

    expect(local.adapterEnv.NGERTIIN_PROVIDER_CONNECTION_ID).toBeUndefined()
    local.release()
  })

  test('stops with explicit quota error when Personal Provider is exhausted and never falls back to Org Provider', async () => {
    const personal = makeConnection({
      connectionId: 'conn-personal-exhausted',
      ownerId: 'user-a',
      scope: 'personal',
      backing: 'vps_user_sandbox',
      label: 'User A Personal Codex',
    })
    const org = makeConnection({
      connectionId: 'conn-org-ready',
      ownerId: 'admin-1',
      scope: 'org',
      backing: 'vps_org_slot',
      label: 'Org Codex',
      access: { everyone: true, userIds: [], managerIds: [] },
    })
    const accessDeps: ProviderAccessDeps = {
      getRole: async () => 'EDITOR',
      findConnection: async (_teamId, id) =>
        id === personal.connectionId ? personal : id === org.connectionId ? org : null,
      listTeamConnections: async () => [personal, org],
    }

    await markProviderSlotRateLimited(
      TEAM_ID,
      personal.connectionId,
      new Date(Date.now() + 600_000),
      'Personal quota exhausted',
      async () => personal,
    )

    await expect(
      prepareProviderTurnDispatch({
        actorId: 'user-a',
        teamId: TEAM_ID,
        connectionId: personal.connectionId,
        runId: 'run-exhausted',
        backendBaseUrl: 'http://backend:3000',
        targetRuntimeId: userSandboxRuntimeId(TEAM_ID, 'user-a', 'codex'),
        accessDeps,
      }),
    ).rejects.toMatchObject({
      status: 429,
      code: 'provider_rate_limited',
      message: expect.stringContaining('will not silently fall back to an Org provider'),
    })
  })

  test('offboarding removes user from Org Provider grants, revokes personal providers, and halts sandbox with volume retention', async () => {
    const orgConn = makeConnection({
      connectionId: 'org-1',
      ownerId: 'admin-1',
      scope: 'org',
      backing: 'vps_org_slot',
      access: { everyone: false, userIds: ['user-a', 'user-b'], managerIds: ['user-a'] },
    })
    const personalConn = makeConnection({
      connectionId: 'personal-a',
      ownerId: 'user-a',
      scope: 'personal',
      backing: 'vps_user_sandbox',
    })
    const otherPersonal = makeConnection({
      connectionId: 'personal-b',
      ownerId: 'user-b',
      scope: 'personal',
      backing: 'vps_user_sandbox',
    })

    const store = new Map<string, ProviderConnection>([
      [orgConn.connectionId, orgConn],
      [personalConn.connectionId, personalConn],
      [otherPersonal.connectionId, otherPersonal],
    ])
    const audits: Omit<ProviderAuditEntry, '_id' | 'changedAt'>[] = []
    const deprovisionedTargets: { teamId: string; userId: string; reason: string }[] = []

    const summary = await offboardMemberProvidersAndSandbox(
      TEAM_ID,
      'user-a',
      { actorUserId: 'admin-1', via: 'team_removal' },
      {
        listTeamConnections: async () => [...store.values()].filter((c) => !c.archivedAt),
        updateAccess: async (_teamId, connectionId, access) => {
          const doc = store.get(connectionId)

          if (!doc) return null
          const updated = { ...doc, access }

          store.set(connectionId, updated)

          return updated
        },
        revokeConnection: async (_teamId, connectionId) => {
          const doc = store.get(connectionId)

          if (!doc) return null
          const revoked: ProviderConnection = {
            ...doc,
            status: 'revoked',
            archivedAt: new Date(),
          }

          store.set(connectionId, revoked)

          return revoked
        },
        recordAudit: async (entry) => {
          audits.push(entry)
        },
        deprovisionSandbox: async (teamId, userId, reason) => {
          deprovisionedTargets.push({ teamId, userId, reason })

          return { status: 'deprovisioned' }
        },
      },
    )

    expect(summary).toEqual({
      revokedOrgGrants: ['org-1'],
      revokedPersonalConnections: ['personal-a'],
      sandboxDeprovisioned: true,
    })
    expect(store.get('org-1')?.access).toEqual({
      everyone: false,
      userIds: ['user-b'],
      managerIds: [],
    })
    expect(store.get('personal-a')?.status).toBe('revoked')
    expect(store.get('personal-b')?.status).toBe('ready')
    expect(deprovisionedTargets).toEqual([
      {
        teamId: TEAM_ID,
        userId: 'user-a',
        reason: 'team_removal',
      },
    ])
    expect(audits.map((a) => `${a.connectionId}:${a.action}`)).toEqual([
      'org-1:access_changed',
      'personal-a:revoked',
    ])
  })
})
