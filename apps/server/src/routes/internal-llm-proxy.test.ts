import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'

import { Hono } from 'hono'

import { config } from '@/config'
import { providerIdentity } from '@/lib/agent/providers/identity'
import { mintLlmProxyToken } from '@/lib/agent/providers'
import { encryptDatabaseCredentialWithKey, decryptDatabaseCredentialWithKey } from '@/lib/database-credentials'
import { errorHandler } from '@/lib/errors'

import { createInternalLlmProxyRoutes } from './internal-llm-proxy'

import type {
  ProviderAccessDeps,
  ProviderConnection,
  ProviderProxyUsageRecord,
  ProviderUsageStore,
} from '@/lib/agent/providers'

const TEAM_ID = 'team-1'
const OWNER_ID = 'user-admin'
const USER_A = 'user-a'
const MASTER_KEY = { raw: randomBytes(32).toString('base64'), keyId: 'test-key' }

const origJwtSecret = config.auth.jwtSecret

function makeConnection(overrides: Partial<ProviderConnection> = {}): ProviderConnection {
  const now = new Date()

  return {
    connectionId: 'conn-openai-1',
    teamId: TEAM_ID,
    ownerId: OWNER_ID,
    scope: 'org',
    provider: 'openai-api',
    billingMode: 'api_key',
    backing: 'control_plane_proxy',
    label: 'Org OpenAI Key',
    status: 'ready',
    access: { everyone: false, userIds: [USER_A], managerIds: [] },
    encryptedSecret: encryptDatabaseCredentialWithKey('sk-live-super-secret-key', MASTER_KEY),
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function buildApp(options: {
  connection: ProviderConnection | null
  dailyRuns?: number
  monthlySpend?: number
  upstreamResponse?: (url: string, init?: RequestInit) => Promise<Response>
  isRunActive?: (connectionId: string, runId: string) => boolean
}) {
  const recorded: Omit<ProviderProxyUsageRecord, '_id' | 'createdAt'>[] = []
  const captured: { url: string; headers: Headers; body?: string }[] = []

  const access: ProviderAccessDeps = {
    getRole: async () => 'VIEWER',
    findConnection: async (_teamId, connectionId) =>
      options.connection && options.connection.connectionId === connectionId
        ? options.connection
        : null,
    listTeamConnections: async () => (options.connection ? [options.connection] : []),
  }
  const usage: ProviderUsageStore = {
    countDailyRuns: async () => options.dailyRuns ?? 0,
    sumMonthlySpendUsd: async () => options.monthlySpend ?? 0,
    recordUsage: async (entry) => {
      recorded.push(entry)
    },
  }
  const fetchUpstream = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const headers = new Headers(init?.headers)

    captured.push({ url, headers, body: typeof init?.body === 'string' ? init.body : undefined })
    if (options.upstreamResponse) return options.upstreamResponse(url, init)

    return new Response(
      JSON.stringify({
        id: 'chatcmpl-1',
        model: 'gpt-5.4',
        usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }) as typeof fetch

  const app = new Hono()

  app.onError(errorHandler)
  app.route(
    '/internal/llm-proxy',
    createInternalLlmProxyRoutes({
      access,
      usage,
      decryptSecret: (envelope) => decryptDatabaseCredentialWithKey(envelope, MASTER_KEY),
      fetchUpstream,
      ...(options.isRunActive ? { isRunActive: options.isRunActive } : {}),
    }),
  )

  return { app, captured, recorded }
}

beforeEach(() => {
  config.auth.jwtSecret = 'test-jwt-secret-with-at-least-32-characters-12345'
})

afterEach(() => {
  config.auth.jwtSecret = origJwtSecret
})

describe('internal LLM credential proxy (P1.3)', () => {
  test('rejects missing or invalid per-run JWT with 401', async () => {
    const { app } = buildApp({ connection: makeConnection() })

    const noAuth = await app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-5.4' }),
    })

    expect(noAuth.status).toBe(401)

    const badAuth = await app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer not-a-jwt' },
    })

    expect(badAuth.status).toBe(401)
  })

  test('only forwards the original chat request and checks its actual model and size', async () => {
    const connection = makeConnection({ provider: 'custom-openai', baseUrl: 'https://example.test/api' })
    const { app, captured } = buildApp({ connection })
    const token = await mintLlmProxyToken({
      runId: 'pi-chat', teamId: TEAM_ID, actorId: USER_A, connectionId: connection.connectionId,
      identity: providerIdentity(connection), allowedModels: ['selected'],
    })
    const send = (input: string, model = 'selected') => app.request('/internal/llm-proxy/custom-openai/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ngertiinGzip: gzipSync(input).toString('base64'), stream: true, model }),
    })
    const original = JSON.stringify({
      model: 'selected', messages: [{ role: 'user', content: 'こんにちは' }], stream: true,
      temperature: 0.4, reasoning_effort: 'high',
    })

    expect((await send(original)).status).toBe(200)
    expect(captured[0]?.body).toBe(original)
    expect((await send('invalid data')).status).toBe(400)
    expect((await send(original + ' '.repeat(524288))).status).toBe(400)
    const other = original.replace('selected', 'other')

    expect((await send(other)).status).toBe(400)
    expect((await send(other, 'other')).status).toBe(403)
    expect(captured).toHaveLength(1)
  })

  test('refuses a token whose run has ended, before touching the key', async () => {
    const connection = makeConnection()
    const { app, captured } = buildApp({
      connection,
      isRunActive: (connectionId, runId) => connectionId === connection.connectionId && runId === 'live',
    })
    const tokenFor = (runId: string) =>
      mintLlmProxyToken({ runId, teamId: TEAM_ID, actorId: USER_A, connectionId: connection.connectionId })
    const call = async (runId: string) =>
      app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await tokenFor(runId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4' }),
      })

    expect((await call('ended')).status).toBe(401)
    expect(captured).toHaveLength(0)
    expect((await call('live')).status).toBe(200)
  })

  test('Muse catalog and inference use Meta with the selected key and a scoped model', async () => {
    const connection = makeConnection({
      provider: 'muse-code',
      limits: { allowedModels: ['chosen'] },
    })
    const { app, captured, recorded } = buildApp({ connection })
    const token = await mintLlmProxyToken({
      runId: 'muse-turn',
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: connection.connectionId,
    })
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    const path = '/internal/llm-proxy/muse-code/'
    const invoke = (model?: string) =>
      app.request(path + 'v1/responses', {
        method: 'POST',
        headers,
        body: JSON.stringify({ model }),
      })

    expect((await app.request(path + 'muse-code/models', { headers })).status).toBe(200)
    expect(captured[0]?.url).toBe('https://api.meta.ai/muse-code/models')
    expect(captured[0]?.headers.get('authorization')).toBe('Bearer sk-live-super-secret-key')
    expect(recorded).toHaveLength(0)
    expect((await app.request(path + 'other', { headers })).status).toBe(403)
    expect((await invoke()).status).toBe(400)
    expect((await invoke('different')).status).toBe(403)
    expect((await invoke('chosen')).status).toBe(200)
    expect(captured).toHaveLength(2)
    expect(captured[1]?.url).toBe('https://api.meta.ai/v1/responses')
    expect(recorded).toHaveLength(1)
  })

  test('a team turn rechecks each speaker and the payer before every upstream call', async () => {
    const connection = makeConnection()
    const speaker = 'teammate'

    connection.access!.userIds.push(speaker)
    const { app, captured, recorded } = buildApp({ connection })
    const token = await mintLlmProxyToken({
      runId: 'group-run',
      teamId: TEAM_ID,
      actorId: USER_A,
      participants: [speaker],
      connectionId: connection.connectionId,
      identity: providerIdentity(connection),
    })
    const send = () =>
      app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-5.4', messages: [{ role: 'user', content: 'hi' }] }),
      })

    expect((await send()).status).toBe(200)
    connection.access!.userIds = [USER_A]
    expect((await send()).status).toBe(403)
    connection.access!.userIds.push(speaker)
    connection.ownerId = 'different-owner'
    expect((await send()).status).toBe(403)
    expect(captured).toHaveLength(1)
    expect(recorded).toHaveLength(1)
  })

  test('decrypts API key in memory, forwards to OpenAI, strips proxy JWT, and records usage', async () => {
    const connection = makeConnection()
    const { app, captured, recorded } = buildApp({ connection })
    const token = await mintLlmProxyToken({
      runId: 'run-1',
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: connection.connectionId,
    })

    const res = await app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: 'gpt-5.4', messages: [{ role: 'user', content: 'hi' }] }),
    })

    expect(res.status).toBe(200)
    expect(captured).toHaveLength(1)
    expect(captured[0]!.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(captured[0]!.headers.get('authorization')).toBe('Bearer sk-live-super-secret-key')
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: connection.connectionId,
      runId: 'run-1',
      model: 'gpt-5.4',
      inputTokens: 120,
      outputTokens: 45,
      totalTokens: 165,
    })
  })

  test('routes anthropic-api with x-api-key header and supports SSE passthrough', async () => {
    const connection = makeConnection({
      connectionId: 'conn-anthropic-1',
      provider: 'anthropic-api',
      encryptedSecret: encryptDatabaseCredentialWithKey('sk-ant-secret-key', MASTER_KEY),
    })
    const { app, captured, recorded } = buildApp({
      connection,
      upstreamResponse: async () =>
        new Response(
          [
            'event: message_start',
            'data: {"type":"message_start","message":{"model":"claude-sonnet-4-6","usage":{"input_tokens":200,"output_tokens":1}}}',
            '',
            'event: message_delta',
            'data: {"type":"message_delta","usage":{"output_tokens":37}}',
            '',
          ].join('\n'),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
    })
    const token = await mintLlmProxyToken({
      runId: 'run-2',
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: connection.connectionId,
    })

    // Pi's Anthropic client sends the run token as its key.
    const res = await app.request('/internal/llm-proxy/anthropic-api/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: 'claude-sonnet-4-6', stream: true }),
    })

    expect(res.status).toBe(200)
    expect(await res.text()).toContain('message_start')
    expect(captured[0]!.url).toBe('https://api.anthropic.com/v1/messages')
    expect(captured[0]!.headers.get('x-api-key')).toBe('sk-ant-secret-key')
    expect(captured[0]!.headers.get('authorization')).toBeNull()
    await Bun.sleep(1)
    expect(recorded.at(-1)).toMatchObject({
      model: 'claude-sonnet-4-6',
      inputTokens: 200,
      outputTokens: 37,
      totalTokens: 237,
    })
  })

  test('fails immediately with provider_access_revoked when connection is revoked mid-session', async () => {
    const connection = makeConnection({ status: 'revoked', archivedAt: new Date() })
    const { app, captured } = buildApp({ connection })
    const token = await mintLlmProxyToken({
      runId: 'run-3',
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: connection.connectionId,
    })

    const res = await app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })

    expect(res.status).toBe(403)
    expect((await res.json()) as { error?: { code?: string } }).toMatchObject({
      error: { code: 'provider_access_revoked' },
    })
    expect(captured).toHaveLength(0)
  })

  test('enforces allowedModels, daily run caps, monthly spend caps, and blocks metadata hosts', async () => {
    const connection = makeConnection({
      limits: { allowedModels: ['gpt-5.4-mini'], maxDailyRuns: 5, maxMonthlySpendUsd: 50 },
    })
    const { app } = buildApp({ connection })
    const token = await mintLlmProxyToken({
      runId: 'run-4',
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: connection.connectionId,
      allowedModels: ['gpt-5.4-mini'],
    })

    const badModel = await app.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-5.4' }),
    })

    expect(badModel.status).toBe(403)

    const dailyCapped = buildApp({ connection, dailyRuns: 5 }).app
    const dailyRes = await dailyCapped.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-5.4-mini' }),
    })

    expect(dailyRes.status).toBe(429)

    const spendCapped = buildApp({ connection, monthlySpend: 50 }).app
    const spendRes = await spendCapped.request('/internal/llm-proxy/openai-api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-5.4-mini' }),
    })

    expect(spendRes.status).toBe(429)

    const ssrfConn = makeConnection({
      connectionId: 'conn-custom-1',
      provider: 'custom-openai',
      baseUrl: 'http://169.254.169.254/latest',
    })
    const ssrfToken = await mintLlmProxyToken({
      runId: 'run-5',
      teamId: TEAM_ID,
      actorId: USER_A,
      connectionId: ssrfConn.connectionId,
    })
    const ssrfRes = await buildApp({ connection: ssrfConn }).app.request(
      '/internal/llm-proxy/custom-openai/v1/chat/completions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${ssrfToken}` },
      },
    )

    expect(ssrfRes.status).toBe(403)
  })
})
