import { byCodeUnit } from '../sort-order'
import { beforeEach, describe, expect, test } from 'bun:test'

import { createProviderSchema } from '@/routes/agent/routes-providers-helpers'

import {
  isProviderTurnActive,
  offboardMemberProviders,
  prepareProviderTurnDispatch,
  requireHarnessConnection,
  resetProviderTurnLeasesForTest,
} from './index'

import type { ProviderAccessDeps } from './access'
import type { ProviderAuditEntry } from './audit'
import type { ProviderConnection } from './types'

const TEAM_ID = '69e989027ab63e8d6a0ffcb6'

function makeConnection(overrides: Partial<ProviderConnection>): ProviderConnection {
  const now = new Date()

  return {
    connectionId: 'conn-org-anthropic',
    teamId: TEAM_ID,
    ownerId: 'admin-1',
    scope: 'org',
    provider: 'anthropic-api',
    billingMode: 'api_key',
    backing: 'control_plane_proxy',
    label: 'Org Anthropic',
    status: 'ready',
    access: { everyone: false, userIds: ['user-b'], managerIds: [] },
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function depsFor(connection: ProviderConnection): ProviderAccessDeps {
  return {
    getRole: async (actorId) => (actorId === 'admin-1' ? 'ADMINISTRATOR' : 'EDITOR'),
    findConnection: async () => connection,
    listTeamConnections: async () => [connection],
  }
}

const dispatch = (connection: ProviderConnection, actorId: string, harness = 'pi') =>
  prepareProviderTurnDispatch({
    actorId,
    teamId: TEAM_ID,
    connectionId: connection.connectionId,
    runId: `run-${actorId}`,
    backendBaseUrl: 'http://backend:3000/',
    harness,
    accessDeps: depsFor(connection),
  })

describe('API-key provider dispatch and offboarding', () => {
  beforeEach(() => resetProviderTurnLeasesForTest())

  test('only API-key connections can be created; subscriptions are signed in on a computer', () => {
    const base = { scope: 'org', provider: 'anthropic-api', label: 'Org key', apiKey: 'sk-ant-x' }

    expect(createProviderSchema.safeParse({ ...base, billingMode: 'api_key' }).success).toBe(true)
    expect(createProviderSchema.safeParse({ ...base, billingMode: 'subscription' }).success).toBe(
      false,
    )
    expect(
      createProviderSchema.safeParse({ ...base, billingMode: 'api_key', provider: 'codex' })
        .success,
    ).toBe(false)
  })

  test('a granted member gets only the proxy URL and a per-run token, held by a turn lease', async () => {
    const connection = makeConnection({})
    const prepared = await dispatch(connection, 'user-b')

    expect(Object.keys(prepared.adapterEnv).sort(byCodeUnit)).toEqual([
      'NGERTIIN_LLM_PROXY_TOKEN',
      'NGERTIIN_LLM_PROXY_URL',
    ])
    expect(prepared.adapterEnv.NGERTIIN_LLM_PROXY_URL).toBe(
      'http://backend:3000/internal/llm-proxy/anthropic-api',
    )
    expect(isProviderTurnActive(connection.connectionId, 'run-user-b')).toBe(true)
    await prepared.release()
    expect(isProviderTurnActive(connection.connectionId, 'run-user-b')).toBe(false)
  })

  test('refuses members without a grant, revoked connections, and unsupported agents', async () => {
    const connection = makeConnection({})

    await expect(dispatch(connection, 'user-c')).rejects.toMatchObject({
      status: 403,
      code: 'provider_access_revoked',
    })
    await expect(dispatch(makeConnection({ status: 'revoked' }), 'user-b')).rejects.toMatchObject({
      code: 'provider_access_revoked',
    })
    for (const harness of ['claude-code', 'codex', 'opencode'])
      await expect(dispatch(connection, 'user-b', harness)).rejects.toMatchObject({
        code: 'provider_harness_unsupported',
      })
    await expect(
      dispatch(makeConnection({ provider: 'muse-code' }), 'user-b'),
    ).rejects.toMatchObject({ code: 'provider_harness_unsupported' })
    expect(isProviderTurnActive(connection.connectionId, 'run-user-b')).toBe(false)
  })

  test('Muse Code requires its own API-key connection and never uses a Pi key', async () => {
    expect(() => requireHarnessConnection('muse-code')).toThrow('Choose a Muse Code API key')
    await expect(dispatch(makeConnection({}), 'user-b', 'muse-code')).rejects.toMatchObject({
      code: 'provider_harness_unsupported',
    })
    const connection = makeConnection({ provider: 'muse-code' })
    const turn = await dispatch(connection, 'user-b', 'muse-code')

    expect(turn.adapterEnv.NGERTIIN_LLM_PROXY_URL).toBe(
      'http://backend:3000/internal/llm-proxy/muse-code',
    )
    expect(turn.adapterEnv.META_API_KEY).toBeUndefined()
    await turn.release()
    expect(isProviderTurnActive(connection.connectionId, 'run-user-b')).toBe(false)
  })

  test('a custom endpoint needs its model IDs, which reach Pi beside the proxy URL', async () => {
    const custom = makeConnection({ provider: 'custom-openai', baseUrl: 'https://llm.example/v1' })

    await expect(dispatch(custom, 'user-b')).rejects.toMatchObject({
      code: 'provider_models_required',
    })
    const prepared = await dispatch(
      { ...custom, limits: { allowedModels: ['qwen-coder', 'llama-4'] } },
      'user-b',
    )

    expect(prepared.adapterEnv.NGERTIIN_LLM_PROXY_MODELS).toBe('qwen-coder,llama-4')
    await prepared.release()
  })

  test('a personal connection runs only for its owner', async () => {
    const personal = makeConnection({ scope: 'personal', ownerId: 'user-a', access: undefined })

    await expect(dispatch(personal, 'admin-1')).rejects.toMatchObject({
      status: 403,
      code: 'provider_access_revoked',
    })
    await expect(dispatch(personal, 'user-a')).resolves.toBeDefined()
  })

  test('offboarding strips org grants and revokes the member’s personal connections', async () => {
    const store = new Map<string, ProviderConnection>(
      [
        makeConnection({
          connectionId: 'org-1',
          access: { everyone: false, userIds: ['user-a', 'user-b'], managerIds: ['user-a'] },
        }),
        makeConnection({ connectionId: 'personal-a', scope: 'personal', ownerId: 'user-a' }),
        makeConnection({ connectionId: 'personal-b', scope: 'personal', ownerId: 'user-b' }),
      ].map((connection) => [connection.connectionId, connection]),
    )
    const audits: Omit<ProviderAuditEntry, '_id' | 'changedAt'>[] = []

    const summary = await offboardMemberProviders(
      TEAM_ID,
      'user-a',
      { actorUserId: 'admin-1', via: 'team_removal' },
      {
        listTeamConnections: async () => [...store.values()].filter((c) => !c.archivedAt),
        updateAccess: async (_teamId, connectionId, access) => {
          const updated = { ...store.get(connectionId)!, access }

          store.set(connectionId, updated)

          return updated
        },
        revokeConnection: async (_teamId, connectionId) => {
          const revoked = {
            ...store.get(connectionId)!,
            status: 'revoked' as const,
            archivedAt: new Date(),
          }

          store.set(connectionId, revoked)

          return revoked
        },
        recordAudit: async (entry) => {
          audits.push(entry)
        },
      },
    )

    expect(summary).toEqual({
      revokedOrgGrants: ['org-1'],
      revokedPersonalConnections: ['personal-a'],
    })
    expect(store.get('org-1')?.access).toEqual({
      everyone: false,
      userIds: ['user-b'],
      managerIds: [],
    })
    expect(store.get('personal-b')?.status).toBe('ready')
    expect(audits.map((a) => `${a.connectionId}:${a.action}`)).toEqual([
      'org-1:access_changed',
      'personal-a:revoked',
    ])
  })
})
