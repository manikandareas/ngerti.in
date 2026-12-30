import { randomUUID } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { requireProviderAccess } from '@/lib/agent/providers'
import { encryptDatabaseCredentialWithKey } from '@/lib/database-credentials'
import { AppError } from '@/lib/errors'

import { createProviderRoutes } from './routes-providers'

import type { ProviderRouteDependencies } from './routes-providers'
import type { ProviderAuditEntry, ProviderConnection } from '@/lib/agent/providers'
import type { NgertiinTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/middleware/auth'

const TEAM_ID = '69e989027ab63e8d6a0ffcb6'
const TEST_MASTER_KEY = {
  raw: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  keyId: 'test-key',
}

type Actor = { id: string; role: NgertiinTeamRole }

function createHarness(members: Actor[]) {
  const store = new Map<string, ProviderConnection>()
  const audit: ProviderAuditEntry[] = []
  const roleMap = new Map(members.map((member) => [member.id, member.role]))

  const deps: ProviderRouteDependencies = {
    access: {
      getRole: async (actorId, teamId) =>
        teamId === TEAM_ID ? (roleMap.get(actorId) ?? null) : null,
      findConnection: async (teamId, connectionId, options) => {
        const found = store.get(`${teamId}:${connectionId}`) ?? null

        if (!found) return null
        if (!options?.includeArchived && found.archivedAt) return null

        return found
      },
      listTeamConnections: async (teamId) =>
        [...store.values()].filter((row) => row.teamId === teamId && !row.archivedAt),
    },
    teamMembers: async (teamId) =>
      teamId === TEAM_ID ? members.map((member) => ({ id: member.id })) : [],
    insertConnection: async (input) => {
      const now = new Date()
      const doc: ProviderConnection = {
        connectionId: input.connectionId ?? randomUUID(),
        teamId: input.teamId,
        ownerId: input.ownerId,
        scope: input.scope,
        provider: input.provider,
        billingMode: input.billingMode,
        backing: input.backing,
        label: input.label,
        status: input.status,
        ...(input.scope === 'org'
          ? { access: input.access ?? { everyone: false, userIds: [], managerIds: [] } }
          : {}),
        ...(input.limits ? { limits: input.limits } : {}),
        ...(input.billingMode === 'api_key' && input.encryptedSecret
          ? { encryptedSecret: input.encryptedSecret }
          : {}),
        ...(input.baseUrl ? { baseUrl: input.baseUrl } : {}),
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      }

      store.set(`${doc.teamId}:${doc.connectionId}`, doc)

      return doc
    },
    updateConnection: async (teamId, connectionId, patch) => {
      const existing = store.get(`${teamId}:${connectionId}`)

      if (!existing || existing.archivedAt) return null
      const next: ProviderConnection = {
        ...existing,
        ...(patch.label !== undefined ? { label: patch.label } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.encryptedSecret !== undefined ? { encryptedSecret: patch.encryptedSecret } : {}),
        updatedAt: new Date(),
      }

      if (patch.limits === null) delete next.limits
      else if (patch.limits !== undefined) next.limits = patch.limits
      if (patch.baseUrl === null) delete next.baseUrl
      else if (patch.baseUrl !== undefined) next.baseUrl = patch.baseUrl
      store.set(`${teamId}:${connectionId}`, next)

      return next
    },
    updateAccess: async (teamId, connectionId, access) => {
      const existing = store.get(`${teamId}:${connectionId}`)

      if (!existing || existing.archivedAt || existing.scope !== 'org') return null
      const next: ProviderConnection = { ...existing, access, updatedAt: new Date() }

      store.set(`${teamId}:${connectionId}`, next)

      return next
    },
    revokeConnection: async (teamId, connectionId) => {
      const existing = store.get(`${teamId}:${connectionId}`)

      if (!existing || existing.archivedAt) return null
      const now = new Date()
      const next: ProviderConnection = {
        ...existing,
        status: 'revoked',
        archivedAt: now,
        updatedAt: now,
      }

      store.set(`${teamId}:${connectionId}`, next)

      return next
    },
    encryptSecret: (plaintext) => encryptDatabaseCredentialWithKey(plaintext, TEST_MASTER_KEY),
    recordAudit: async (entry) => {
      audit.push({ ...entry, changedAt: entry.changedAt ?? new Date() })
    },
    listAudit: async (teamId, connectionId, limit) =>
      audit
        .filter((entry) => entry.teamId === teamId && entry.connectionId === connectionId)
        .slice(-(limit ?? 50))
        .reverse(),
  }

  function as(actor: Actor) {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code, message: err.message } }, err.status as never)
      }

      return c.json({ error: { code: 'internal', message: String(err) } }, 500)
    })
    app.use('*', async (c, next) => {
      c.set('userId', actor.id)
      c.set('teamId', TEAM_ID)
      c.set('teamRole', actor.role)
      await next()
    })
    app.route('/providers', createProviderRoutes(deps))

    return app
  }

  return { as, deps, store, audit, roleMap }
}

describe('provider connections registry and access control', () => {
  const admin: Actor = { id: 'admin-1', role: 'ADMINISTRATOR' }
  const userA: Actor = { id: 'user-a', role: 'EDITOR' }
  const userB: Actor = { id: 'user-b', role: 'EDITOR' }

  test('a custom provider needs a URL and model IDs before creation or reconfiguration', async () => {
    const { as, store } = createHarness([admin, userA])
    const base = {
      scope: 'org',
      billingMode: 'api_key',
      provider: 'custom-openai',
      apiKey: 'test',
      label: 'Custom',
    }
    const url = { baseUrl: 'https://example.com/v1' }
    const headers = { 'content-type': 'application/json' }
    const create = (body: object) =>
      as(admin).request('/providers', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...base, ...body }),
      })

    expect((await create({})).status).toBe(400)
    expect((await create(url)).status).toBe(400)
    expect(store.size).toBe(0)
    const result = await create({ ...url, limits: { allowedModels: ['model-a'] } })

    expect(result.status).toBe(201)
    const { provider } = (await result.json()) as { provider: { connectionId: string } }
    const update = await as(admin).request(`/providers/${provider.connectionId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ limits: null }),
    })

    expect(update.status).toBe(400)
    const denied = await as(userA).request('/providers/check-models', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...url, apiKey: 'test' }),
    })

    expect(denied.status).toBe(403)
  })

  test('Org provider shared with User A only is visible to User A and returns 404/403 to User B', async () => {
    const { as, audit, store } = createHarness([admin, userA, userB])

    // Admin creates an Org API-key provider; the key comes later.
    const createdRes = await as(admin).request('/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'org',
        provider: 'anthropic-api',
        billingMode: 'api_key',
        label: 'Team Anthropic',
      }),
    })

    expect(createdRes.status).toBe(201)
    const { provider } = (await createdRes.json()) as {
      provider: { connectionId: string; status: string; backing: string; hasSecret: boolean }
    }

    expect(provider.backing).toBe('control_plane_proxy')
    expect(provider.status).toBe('sign_in_required')
    expect(provider.hasSecret).toBe(false)

    // Share with User A only (filtering out non-members).
    const shareRes = await as(admin).request(`/providers/${provider.connectionId}/access`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        everyone: false,
        userIds: [userA.id, 'outsider-ghost'],
        managerIds: [],
      }),
    })

    expect(shareRes.status).toBe(200)
    const sharedBody = (await shareRes.json()) as {
      provider: { access?: { everyone: boolean; userIds: string[]; managerIds: string[] } }
    }

    expect(sharedBody.provider.access).toEqual({
      everyone: false,
      userIds: [userA.id],
      managerIds: [],
    })

    // User A sees it in list and can read it directly, without seeing management access list.
    const listA = await as(userA).request('/providers')

    expect(listA.status).toBe(200)
    const listABody = (await listA.json()) as {
      providers: { connectionId: string; canManage: boolean; access?: unknown }[]
    }

    expect(listABody.providers).toHaveLength(1)
    expect(listABody.providers[0]?.connectionId).toBe(provider.connectionId)
    expect(listABody.providers[0]?.canManage).toBe(false)
    expect(listABody.providers[0]?.access).toBeUndefined()

    const directA = await as(userA).request(`/providers/${provider.connectionId}`)

    expect(directA.status).toBe(200)

    // User A cannot mutate or delete it.
    const patchA = await as(userA).request(`/providers/${provider.connectionId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'Hijacked' }),
    })

    expect(patchA.status).toBe(403)

    // User B does not see it and receives 404 on direct API access.
    const listB = await as(userB).request('/providers')

    expect(((await listB.json()) as { providers: unknown[] }).providers).toEqual([])
    const directB = await as(userB).request(`/providers/${provider.connectionId}`)

    expect(directB.status).toBe(404)
    const shareB = await as(userB).request(`/providers/${provider.connectionId}/access`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ everyone: true, userIds: [] }),
    })

    expect(shareB.status).toBe(404)

    // Audit recorded create + access change.
    expect(audit.map((entry) => entry.action)).toEqual(['created', 'access_changed'])
    expect(store.get(`${TEAM_ID}:${provider.connectionId}`)?.encryptedSecret).toBeUndefined()
  })

  test('Personal provider is strictly private to owner even from team admins, and API keys are encrypted and never leaked', async () => {
    const { as, store } = createHarness([admin, userA])

    // Non-admin cannot create Org provider.
    const forbiddenOrg = await as(userA).request('/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'org',
        provider: 'openai-api',
        billingMode: 'api_key',
        label: 'Unauthorized Org Key',
        apiKey: 'sk-test-secret',
      }),
    })

    expect(forbiddenOrg.status).toBe(403)

    // User A creates Personal API-key provider.
    const createdRes = await as(userA).request('/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'personal',
        provider: 'openai-api',
        billingMode: 'api_key',
        label: 'My OpenAI Key',
        apiKey: 'sk-live-secret-1234',
        limits: { allowedModels: ['gpt-5.4'], maxMonthlySpendUsd: 50 },
      }),
    })

    expect(createdRes.status).toBe(201)
    const rawText = await createdRes.text()

    expect(rawText).not.toContain('sk-live-secret-1234')
    const { provider } = JSON.parse(rawText) as {
      provider: { connectionId: string; status: string; hasSecret: boolean; backing: string }
    }

    expect(provider.status).toBe('ready')
    expect(provider.hasSecret).toBe(true)
    expect(provider.backing).toBe('control_plane_proxy')
    expect(store.get(`${TEAM_ID}:${provider.connectionId}`)?.encryptedSecret?.alg).toBe('A256GCM')

    // Even team admin cannot see or access User A's personal provider.
    const adminList = await as(admin).request('/providers')

    expect(((await adminList.json()) as { providers: unknown[] }).providers).toEqual([])
    const adminDirect = await as(admin).request(`/providers/${provider.connectionId}`)

    expect(adminDirect.status).toBe(404)

    // Personal providers cannot be shared.
    const sharePersonal = await as(userA).request(`/providers/${provider.connectionId}/access`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ everyone: true, userIds: [] }),
    })

    expect(sharePersonal.status).toBe(400)
  })

  test('revoking a connection immediately blocks subsequent access and records audit trail', async () => {
    const { as, deps, audit, roleMap } = createHarness([admin, userA])

    const created = await as(admin).request('/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'org',
        provider: 'anthropic-api',
        billingMode: 'api_key',
        label: 'Shared Anthropic',
        apiKey: 'sk-ant-test',
        access: { everyone: true, userIds: [] },
      }),
    })
    const { provider } = (await created.json()) as { provider: { connectionId: string } }

    // Active member User A has access before revocation.
    await expect(
      requireProviderAccess(userA.id, TEAM_ID, provider.connectionId, 'use', deps.access),
    ).resolves.toBeDefined()

    // Membership removal immediately blocks access.
    roleMap.delete(userA.id)
    await expect(
      requireProviderAccess(userA.id, TEAM_ID, provider.connectionId, 'use', deps.access),
    ).rejects.toThrow(/not a member/i)
    roleMap.set(userA.id, 'EDITOR')

    // Revoking immediately blocks User A with provider_access_revoked.
    const del = await as(admin).request(`/providers/${provider.connectionId}`, { method: 'DELETE' })

    expect(del.status).toBe(200)
    await expect(
      requireProviderAccess(userA.id, TEAM_ID, provider.connectionId, 'use', deps.access),
    ).rejects.toMatchObject({ status: 403, code: 'provider_access_revoked' })
    expect(audit.at(-1)?.action).toBe('revoked')
  })

  test('subscription connections are refused: they are signed in on a computer', async () => {
    const { as } = createHarness([admin])
    const res = await as(admin).request('/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'org',
        provider: 'codex',
        billingMode: 'subscription',
        label: 'Team Codex',
      }),
    })

    expect(res.status).toBe(400)
  })
})
