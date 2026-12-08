import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'

import { config } from '@/config'
import { encryptDatabaseCredentialWithKey } from '@/lib/database-credentials'

import {
  acquireProviderSlotTurn,
  getProviderSlotRuntimeState,
  markProviderSlotRateLimited,
  isProviderTurnActive,
  prepareProviderTurnDispatch,
  resetProviderSlotStateForTest,
  startProviderConnectionLogin,
  verifyLlmProxyToken,
} from './index'

import type { ProviderAccessDeps } from './access'
import type { ProviderLoginDoc } from './provider-login'
import type { ProviderConnection } from './types'
import type { Collection } from 'mongodb'

const TEAM_ID = 'team-org-1'
const ADMIN_ID = 'admin-1'
const USER_A = 'user-a'
const MASTER_KEY = { raw: randomBytes(32).toString('base64'), keyId: 'test-key' }

const origJwtSecret = config.auth.jwtSecret

function makeConn(overrides: Partial<ProviderConnection> = {}): ProviderConnection {
  const now = new Date()

  return {
    connectionId: 'conn-codex-sub-1',
    teamId: TEAM_ID,
    ownerId: ADMIN_ID,
    scope: 'org',
    provider: 'codex',
    billingMode: 'subscription',
    backing: 'vps_org_slot',
    label: 'Team Codex Subscription',
    status: 'ready',
    access: { everyone: false, userIds: [USER_A], managerIds: [] },
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

beforeEach(() => {
  resetProviderSlotStateForTest()
  config.auth.jwtSecret = 'test-jwt-secret-with-at-least-32-characters-12345'
})

afterEach(() => {
  resetProviderSlotStateForTest()
  config.auth.jwtSecret = origJwtSecret
})

describe('subscription slot concurrency, rate-limit guard, login relay, and turn dispatch (P1.2/P1.3)', () => {
  test('tracks concurrent turns, blocks at cap, and refuses without fallback when rate-limited', async () => {
    const conn = makeConn()
    const lease1 = acquireProviderSlotTurn(conn, { runId: 'run-1', maxConcurrentTurns: 2 })
    const lease2 = acquireProviderSlotTurn(conn, { runId: 'run-2', maxConcurrentTurns: 2 })

    expect(getProviderSlotRuntimeState(conn, 2).activeTurns).toBe(2)
    expect(() => acquireProviderSlotTurn(conn, { runId: 'run-3', maxConcurrentTurns: 2 })).toThrow(
      /concurrency limit/,
    )

    lease1.release()
    lease2.release()
    expect(getProviderSlotRuntimeState(conn, 2).activeTurns).toBe(0)

    const resetsAt = new Date(Date.now() + 120_000)

    await markProviderSlotRateLimited(TEAM_ID, conn.connectionId, resetsAt, 'quota_exhausted', async () => null)
    const state = getProviderSlotRuntimeState(conn, 2)

    expect(state.rateLimitedUntil).toBe(resetsAt.toISOString())
    expect(() => acquireProviderSlotTurn(conn, { runId: 'run-4' })).toThrow(/rate-limited/)
  })

  test('streams Codex device-code relay, updates slotRef on completion, and writes sign_in audit', async () => {
    let stored = makeConn({ status: 'sign_in_required' })
    const audits: { action: string }[] = []
    const loginDocs = new Map<string, ProviderLoginDoc>()

    const fakeCollection = {
      replaceOne: async (_filter: { _id: string }, doc: ProviderLoginDoc) => {
        loginDocs.set(doc._id, { ...doc })
      },
      updateOne: async (
        filter: { _id: string },
        update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
      ) => {
        const cur = loginDocs.get(filter._id)

        if (!cur) return { matchedCount: 0 }
        const next = { ...cur, ...(update.$set ?? {}) } as Record<string, unknown>

        for (const key of Object.keys(update.$unset ?? {})) delete next[key]
        loginDocs.set(filter._id, next as ProviderLoginDoc)

        return { matchedCount: 1 }
      },
      findOne: async (filter: { _id: string }) => loginDocs.get(filter._id) ?? null,
    } as unknown as Collection<ProviderLoginDoc>

    const access: ProviderAccessDeps = {
      getRole: async () => 'ADMINISTRATOR',
      findConnection: async () => stored,
      listTeamConnections: async () => [stored],
    }

    const started = await startProviderConnectionLogin(TEAM_ID, stored.connectionId, ADMIN_ID, {
      access,
      collection: () => fakeCollection,
      updateConnection: async (_teamId, _connId, patch) => {
        stored = {
          ...stored,
          ...(patch.status ? { status: patch.status } : {}),
          ...(patch.slotRef ? { slotRef: patch.slotRef } : {}),
        }

        return stored
      },
      recordAudit: async (entry) => {
        audits.push({ action: entry.action })
      },
      driver: {
        resolveHost: async () => ({ hostId: 'org-vps-1' }),
        run: async ({ onFrame }) => {
          onFrame({
            type: 'device',
            verificationUri: 'https://auth.openai.com/codex/device',
            userCode: 'ABCD-1234',
          })
          onFrame({ type: 'authenticated' })

          return { hostId: 'org-vps-1', accountLabel: 'team@acme.dev', planLabel: 'Team Pro' }
        },
      },
    })

    expect(started.state).toBe('starting')
    // Allow microtasks from background relay to settle.
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(stored.status).toBe('ready')
    expect(stored.slotRef?.hostId).toBe('org-vps-1')
    expect(stored.slotRef?.slotId).toBe(stored.connectionId)
    expect(stored.slotRef?.planLabel).toBe('Team Pro')
    expect(audits.some((entry) => entry.action === 'sign_in')).toBe(true)
    expect(loginDocs.get(`${TEAM_ID}:${stored.connectionId}`)?.state).toBe('connected')
  })

  test('prepareProviderTurnDispatch mints per-run proxy JWT for API keys without exposing raw secret and fails on revocation', async () => {
    const apiConn = makeConn({
      connectionId: 'conn-api-1',
      provider: 'openai-api',
      billingMode: 'api_key',
      backing: 'control_plane_proxy',
      encryptedSecret: encryptDatabaseCredentialWithKey('sk-raw-never-exposed', MASTER_KEY),
      limits: { allowedModels: ['gpt-5.4'] },
    })
    const access: ProviderAccessDeps = {
      getRole: async () => 'VIEWER',
      findConnection: async () => apiConn,
      listTeamConnections: async () => [apiConn],
    }

    const prepared = await prepareProviderTurnDispatch({
      actorId: USER_A,
      teamId: TEAM_ID,
      connectionId: apiConn.connectionId,
      runId: 'run-api-1',
      backendBaseUrl: 'http://backend:3000',
      accessDeps: access,
    })

    expect(prepared.adapterEnv.NGERTIIN_LLM_PROXY_URL).toBe(
      'http://backend:3000/internal/llm-proxy/openai-api',
    )
    expect(JSON.stringify(prepared.adapterEnv)).not.toContain('sk-raw-never-exposed')
    const claims = verifyLlmProxyToken(prepared.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)

    expect(claims?.connectionId).toBe(apiConn.connectionId)
    expect(claims?.allowedModels).toEqual(['gpt-5.4'])
    expect(isProviderTurnActive(apiConn.connectionId, 'run-api-1')).toBe(true)
    prepared.release()
    expect(isProviderTurnActive(apiConn.connectionId, 'run-api-1')).toBe(false)

    // An API key no agent can reach through the proxy fails loudly instead of at the agent's login.
    await expect(
      prepareProviderTurnDispatch({
        actorId: USER_A,
        teamId: TEAM_ID,
        connectionId: apiConn.connectionId,
        runId: 'run-api-codex',
        backendBaseUrl: 'http://backend:3000',
        harness: 'codex',
        accessDeps: access,
      }),
    ).rejects.toMatchObject({ code: 'provider_harness_unsupported', status: 409 })

    const revokedAccess: ProviderAccessDeps = {
      getRole: async () => 'VIEWER',
      findConnection: async () => ({ ...apiConn, status: 'revoked', archivedAt: new Date() }),
      listTeamConnections: async () => [],
    }

    await expect(
      prepareProviderTurnDispatch({
        actorId: USER_A,
        teamId: TEAM_ID,
        connectionId: apiConn.connectionId,
        runId: 'run-api-2',
        backendBaseUrl: 'http://backend:3000',
        accessDeps: revokedAccess,
      }),
    ).rejects.toMatchObject({ code: 'provider_access_revoked', status: 403 })
  })
})
