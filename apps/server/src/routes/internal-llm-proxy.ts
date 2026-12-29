import { Hono } from 'hono'

import {
  defaultProviderAccessDeps,
  defaultProviderUsageStore,
  enforceProviderProxyLimits,
  isProviderTurnActive,
  requireBoundProviderAccess,
  verifyLlmProxyToken,
} from '@/lib/agent/providers'
import { providerIdentity } from '@/lib/agent/providers/identity'
import { usesApiKeyBilling } from '@/lib/agent/providers/types'
import { decryptDatabaseCredential } from '@/lib/database-credentials'
import { AppError } from '@/lib/errors'
import { isManagedConnection } from '@/lib/managed-ai/catalog'
import { managedProxy } from '@/lib/managed-ai/proxy'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'

import {
  FIXED_UPSTREAMS,
  extractBearerToken,
  isProxyProvider,
  extractRequestedModel,
  resolveUpstreamUrl,
  unpackChatRequest,
  FORWARD_REQUEST_HEADERS,
} from './llm-proxy-requests'
import { customerResponse } from './llm-proxy-response'

import type { ProxyProviderKind, UpstreamFetch } from './llm-proxy-requests'
import type {
  LlmProxyTokenClaims,
  ProviderAccessDeps,
  ProviderUsageStore,
} from '@/lib/agent/providers'
import type { FixtureTransport } from '@/lib/managed-ai/proxy'
import type { Context } from 'hono'

export type LlmProxyDeps = {
  access: ProviderAccessDeps
  usage: ProviderUsageStore
  decryptSecret: typeof decryptDatabaseCredential
  fetchUpstream: UpstreamFetch
  /** Only synthetic Cloud instances may use an injected transport. */
  managedFixture?: FixtureTransport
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

function proxyClaims(c: Context) {
  // Anthropic clients send their key as x-api-key, OpenAI clients as a bearer token.
  const token =
    extractBearerToken(c.req.header('authorization')) ?? c.req.header('x-api-key')?.trim()
  const claims = token ? verifyLlmProxyToken(token) : null

  if (!claims) {
    throw new AppError(
      401,
      'invalid_proxy_token',
      'A valid short-lived per-run LLM proxy token is required',
    )
  }

  return claims
}

async function customerBinding(c: Context, deps: LlmProxyDeps, claims: LlmProxyTokenClaims) {
  // A token read out of a finished turn (e.g. from another process's environ) is worthless.
  if (deps.isRunActive && !deps.isRunActive(claims.connectionId, claims.runId)) {
    throw new AppError(
      401,
      'proxy_token_run_ended',
      'This LLM proxy token belongs to a finished run',
    )
  }

  const providerParam = c.req.param('provider') ?? ''

  if (!isProxyProvider(providerParam)) {
    throw new AppError(
      404,
      'provider_proxy_unsupported',
      `Unsupported proxy provider: ${providerParam}`,
    )
  }

  // The token's run is bound to this connection: a grant removed mid-turn reads as revoked.
  const { connection } = await requireBoundProviderAccess(
    claims.actorId,
    claims.teamId,
    claims.connectionId,
    deps.access,
  )

  if (claims.identity && claims.identity !== providerIdentity(connection))
    throw new AppError(403, 'provider_access_revoked', 'This connection changed. Start a new turn.')
  await Promise.all(
    (claims.participants ?? []).map((id) =>
      requireBoundProviderAccess(id, claims.teamId, claims.connectionId, deps.access),
    ),
  )
  if (!usesApiKeyBilling(connection.billingMode)) {
    throw new AppError(
      400,
      'provider_billing_mismatch',
      'LLM credential proxy only serves API-key connections',
    )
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
    throw new AppError(
      409,
      'provider_secret_missing',
      'No API key is configured for this provider connection',
    )
  }

  return { connection, encryptedSecret: connection.encryptedSecret, providerParam }
}

async function customerRequest(c: Context, providerParam: ProxyProviderKind) {
  const method = c.req.method.toUpperCase()
  const contentType = c.req.header('content-type')
  const raw = method === 'GET' || method === 'HEAD' ? undefined : await c.req.text()

  const reqUrl = new URL(c.req.url)
  const prefixMatch = new RegExp(`/${providerParam}/(.*)$`, 'u').exec(reqUrl.pathname)
  const suffix = prefixMatch?.[1] ?? ''
  const bodyText =
    raw &&
    method === 'POST' &&
    providerParam === 'custom-openai' &&
    suffix === 'chat/completions' &&
    contentType?.toLowerCase().includes('application/json')
      ? unpackChatRequest(raw)
      : raw
  const requestedModel = extractRequestedModel(bodyText, contentType)
  const museModels =
    providerParam === 'muse-code' && method === 'GET' && suffix === 'muse-code/models'

  if (providerParam === 'muse-code' && !museModels) {
    if (method !== 'POST' || suffix !== 'v1/responses')
      throw new AppError(403, 'provider_path_unsupported', 'Unsupported Muse Code request')
    if (!requestedModel)
      throw new AppError(400, 'provider_model_required', 'Choose a model for this Muse Code turn')
  }

  return { method, bodyText, requestedModel, suffix, search: reqUrl.search, museModels }
}

function providerHeaders(c: Context, providerParam: ProxyProviderKind, apiKey: string) {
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

  return upstreamHeaders
}

async function handleProxyRequest(c: Context, deps: LlmProxyDeps): Promise<Response> {
  const claims = proxyClaims(c)

  if (
    claims.managed ||
    isManagedConnection(claims.connectionId) ||
    c.req.param('provider') === 'managed'
  ) {
    if (
      c.req.param('provider') !== 'managed' ||
      !claims.managed ||
      !isManagedConnection(claims.connectionId)
    )
      throw new AppError(403, 'provider_access_denied', 'Invalid managed binding.')

    return managedProxy(c.req.raw, claims, deps.managedFixture)
  }
  const { connection, encryptedSecret, providerParam } = await customerBinding(c, deps, claims)
  const { method, bodyText, requestedModel, suffix, search, museModels } = await customerRequest(
    c,
    providerParam,
  )

  await enforceProviderProxyLimits({
    connection,
    tokenAllowedModels: claims.allowedModels,
    requestedModel,
    store: deps.usage,
  })

  const upstreamUrl = resolveUpstreamUrl(providerParam, connection.baseUrl, suffix, search)

  // Decrypt in memory only; never persist to disk or return in logs/headers.
  const apiKey = deps.decryptSecret(encryptedSecret)
  const upstreamHeaders = providerHeaders(c, providerParam, apiKey)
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
        ? new AppError(
            403,
            'provider_base_url_blocked',
            `Upstream host is not permitted: ${error.message}`,
          )
        : new AppError(502, 'provider_upstream_unreachable', error.message)
    })

  return customerResponse(upstream, deps.usage, claims, {
    provider: providerParam,
    requestedModel,
    museModels,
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

export { PROXY_SUPPORTED_PROVIDERS } from './llm-proxy-requests'
export type { ProxyProviderKind, UpstreamFetch } from './llm-proxy-requests'
