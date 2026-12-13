import { Hono } from 'hono'

import {
  defaultProviderAccessDeps,
  defaultProviderUsageStore,
  enforceProviderProxyLimits,
  extractUpstreamTokenUsage,
  isProviderTurnActive,
  meterEventStream,
  requireBoundProviderAccess,
  verifyLlmProxyToken,
} from '@/lib/agent/providers'
import { decryptDatabaseCredential } from '@/lib/database-credentials'
import { AppError } from '@/lib/errors'
import { blockedUrlReason, OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { logError } from '@/lib/observability'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'

import type { ProviderAccessDeps, ProviderKind, ProviderUsageStore } from '@/lib/agent/providers'
import type { Context } from 'hono'

export const PROXY_SUPPORTED_PROVIDERS = [
  'openai-api',
  'anthropic-api',
  'muse-code',
  'custom-openai',
] as const

export type ProxyProviderKind = (typeof PROXY_SUPPORTED_PROVIDERS)[number]

const UPSTREAM_BASE: Record<Exclude<ProxyProviderKind, 'custom-openai'>, string> = {
  'openai-api': 'https://api.openai.com',
  'anthropic-api': 'https://api.anthropic.com',
  'muse-code': 'https://api.meta.ai',
}

const FIXED_UPSTREAMS = new Set(Object.values(UPSTREAM_BASE))

const FORWARD_REQUEST_HEADERS = [
  'content-type',
  'accept',
  'anthropic-version',
  'anthropic-beta',
  'openai-beta',
  'openai-organization',
  'openai-project',
]

export type UpstreamFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export type LlmProxyDeps = {
  access: ProviderAccessDeps
  usage: ProviderUsageStore
  decryptSecret: typeof decryptDatabaseCredential
  fetchUpstream: UpstreamFetch
  /** When set, a token whose run no longer holds its turn lease is refused. */
  isRunActive?: (connectionId: string, runId: string) => boolean
}

const defaultLlmProxyDeps: LlmProxyDeps = {
  access: defaultProviderAccessDeps,
  usage: defaultProviderUsageStore,
  decryptSecret: decryptDatabaseCredential,
  // A team-configured base URL (custom-openai, a Muse host) is resolved, checked to be
  // public and pinned per request, so the key is never sent to an internal host.
  fetchUpstream: (input, init) => {
    const url = input instanceof Request ? input.url : String(input)

    return FIXED_UPSTREAMS.has(new URL(url).origin)
      ? fetch(url, init)
      : pinnedFetch(url, {
          method: init?.method,
          headers: init?.headers,
          body: init?.body as string | undefined,
        })
  },
  // shortcut: leases are per backend process; move them to Redis before running several backend replicas.
  isRunActive: isProviderTurnActive,
}

function isProxyProvider(value: string): value is ProxyProviderKind {
  return (PROXY_SUPPORTED_PROVIDERS as readonly string[]).includes(value)
}

function resolveUpstreamUrl(
  provider: ProxyProviderKind,
  baseUrl: string | undefined,
  suffix: string,
  search: string,
): string {
  const rawBase =
    provider === 'custom-openai'
      ? baseUrl
      : provider === 'muse-code'
        ? baseUrl || UPSTREAM_BASE['muse-code']
        : UPSTREAM_BASE[provider]

  if (!rawBase) {
    throw new AppError(400, 'provider_base_url_required', 'Custom OpenAI provider requires a baseUrl')
  }

  let parsed: URL

  try {
    parsed = new URL(rawBase)
  } catch {
    throw new AppError(400, 'provider_base_url_invalid', 'Invalid upstream baseUrl configured')
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError(400, 'provider_base_url_invalid', 'Upstream baseUrl must use http(s)')
  }
  const blocked = blockedUrlReason(rawBase)

  if (blocked) {
    throw new AppError(403, 'provider_base_url_blocked', `Upstream host is not permitted: ${blocked}`)
  }

  const cleanBase = stripTrailingSlashes(rawBase)
  const cleanSuffix = suffix.replace(/^\/+/u, '')

  return `${cleanBase}/${cleanSuffix}${search}`
}

function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null
  const match = /^Bearer\s+([^\s]+)$/iu.exec(header.trim())

  return match?.[1] ?? null
}

function extractRequestedModel(rawBody: string | undefined, contentType: string | undefined): string | undefined {
  if (!rawBody || !contentType?.toLowerCase().includes('application/json')) return undefined
  try {
    const parsed = JSON.parse(rawBody) as { model?: unknown }

    return typeof parsed?.model === 'string' && parsed.model.trim() ? parsed.model.trim() : undefined
  } catch {
    return undefined
  }
}

async function handleProxyRequest(c: Context, deps: LlmProxyDeps): Promise<Response> {
  // Anthropic clients send their key as x-api-key, OpenAI clients as a bearer token.
  const token = extractBearerToken(c.req.header('authorization')) ?? c.req.header('x-api-key')?.trim()
  const claims = token ? verifyLlmProxyToken(token) : null

  if (!claims) {
    throw new AppError(401, 'invalid_proxy_token', 'A valid short-lived per-run LLM proxy token is required')
  }

  // A token read out of a finished turn (e.g. from another process's environ) is worthless.
  if (deps.isRunActive && !deps.isRunActive(claims.connectionId, claims.runId)) {
    throw new AppError(401, 'proxy_token_run_ended', 'This LLM proxy token belongs to a finished run')
  }

  const providerParam = c.req.param('provider') ?? ''

  if (!isProxyProvider(providerParam)) {
    throw new AppError(404, 'provider_proxy_unsupported', `Unsupported proxy provider: ${providerParam}`)
  }

  // The token's run is bound to this connection: a grant removed mid-turn reads as revoked.
  const { connection } = await requireBoundProviderAccess(
    claims.actorId,
    claims.teamId,
    claims.connectionId,
    deps.access,
  )

  if (connection.billingMode !== 'api_key') {
    throw new AppError(400, 'provider_billing_mismatch', 'LLM credential proxy only serves API-key connections')
  }
  if (connection.provider !== providerParam) {
    throw new AppError(
      403,
      'provider_mismatch',
      `Token connection is bound to ${connection.provider}, not ${providerParam}`,
    )
  }
  if (connection.status === 'disabled') {
    throw new AppError(403, 'provider_disabled', 'This provider connection is currently disabled')
  }
  if (!connection.encryptedSecret) {
    throw new AppError(409, 'provider_secret_missing', 'No API key is configured for this provider connection')
  }

  const method = c.req.method.toUpperCase()
  const contentType = c.req.header('content-type')
  const bodyText = method === 'GET' || method === 'HEAD' ? undefined : await c.req.text()
  const requestedModel = extractRequestedModel(bodyText, contentType)

  const reqUrl = new URL(c.req.url)
  const prefixMatch = new RegExp(`/${providerParam}/(.*)$`, 'u').exec(reqUrl.pathname)
  const suffix = prefixMatch?.[1] ?? ''
  const museModels =
    providerParam === 'muse-code' && method === 'GET' && suffix === 'muse-code/models'

  if (providerParam === 'muse-code' && !museModels) {
    if (method !== 'POST' || suffix !== 'v1/responses')
      throw new AppError(403, 'provider_path_unsupported', 'Unsupported Muse Code request')
    if (!requestedModel)
      throw new AppError(400, 'provider_model_required', 'Choose a model for this Muse Code turn')
  }

  await enforceProviderProxyLimits({
    connection,
    tokenAllowedModels: claims.allowedModels,
    requestedModel,
    store: deps.usage,
  })

  const upstreamUrl = resolveUpstreamUrl(providerParam, connection.baseUrl, suffix, reqUrl.search)

  // Decrypt in memory only; never persist to disk or return in logs/headers.
  const apiKey = deps.decryptSecret(connection.encryptedSecret)
  const upstreamHeaders = new Headers()

  for (const name of FORWARD_REQUEST_HEADERS) {
    const val = c.req.header(name)

    if (val) upstreamHeaders.set(name, val)
  }
  if (providerParam === 'muse-code') {
    const clientId = c.req.header('x-client-id')

    if (clientId) upstreamHeaders.set('x-client-id', clientId)
  }
  if (providerParam === 'anthropic-api') {
    upstreamHeaders.set('x-api-key', apiKey)
    if (!upstreamHeaders.has('anthropic-version')) {
      upstreamHeaders.set('anthropic-version', '2023-06-01')
    }
  } else {
    upstreamHeaders.set('authorization', `Bearer ${apiKey}`)
  }

  const upstream = await deps
    .fetchUpstream(upstreamUrl, {
      method,
      headers: upstreamHeaders,
      redirect: 'error',
      ...(bodyText !== undefined ? { body: bodyText } : {}),
    })
    .catch((error: unknown) => {
      if (!(error instanceof OutboundBlockedError)) throw error
      throw error.status === 400
        ? new AppError(403, 'provider_base_url_blocked', `Upstream host is not permitted: ${error.message}`)
        : new AppError(502, 'provider_upstream_unreachable', error.message)
    })

  const responseContentType = upstream.headers.get('content-type') ?? ''
  const isEventStream = responseContentType.toLowerCase().includes('text/event-stream')
  const responseHeaders = new Headers()

  for (const headerName of ['content-type', 'cache-control', 'x-request-id', 'retry-after']) {
    const val = upstream.headers.get(headerName)

    if (val) responseHeaders.set(headerName, val)
  }

  // The offline model picker never needs a key. MSP also reads its live catalog on
  // startup. That lookup is scoped to the turn, but must not consume a second run.
  if (museModels)
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders })

  const record = (usage: ReturnType<typeof extractUpstreamTokenUsage>) =>
    void deps.usage
      .recordUsage({
        teamId: claims.teamId,
        actorId: claims.actorId,
        connectionId: claims.connectionId,
        runId: claims.runId,
        provider: connection.provider as ProviderKind,
        ...(usage.model ?? requestedModel ? { model: usage.model ?? requestedModel } : {}),
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens: usage.totalTokens,
        costUsd: usage.costUsd,
      })
      .catch((error: unknown) => {
        logError('agent.llm_proxy.usage_record_failed', error, {
          team_id: claims.teamId,
          connection_id: claims.connectionId,
        })
      })

  if (isEventStream && upstream.body) {
    // Recorded once the stream ends, with the usage its events carried (T2).
    return new Response(meterEventStream(upstream.body, record), {
      status: upstream.status,
      headers: responseHeaders,
    })
  }

  const responseText = await upstream.text()

  if (upstream.ok && responseContentType.toLowerCase().includes('application/json')) {
    try {
      record(extractUpstreamTokenUsage(JSON.parse(responseText) as unknown))
    } catch {
      /* Non-JSON body or partial payload; do not block upstream response. */
    }
  }

  return new Response(responseText, {
    status: upstream.status,
    headers: responseHeaders,
  })
}

/**
 * Internal Scoped LLM Credential Proxy mounted at `/internal/llm-proxy`.
 * Authenticates via short-lived per-run JWT and decrypts API keys in memory only.
 */
export function createInternalLlmProxyRoutes(deps: LlmProxyDeps = defaultLlmProxyDeps) {
  const routes = new Hono()

  routes.post('/:provider/*', (c) => handleProxyRequest(c, deps))
  routes.get('/:provider/*', (c) => handleProxyRequest(c, deps))

  return routes
}

export const internalLlmProxyRoutes = createInternalLlmProxyRoutes()
