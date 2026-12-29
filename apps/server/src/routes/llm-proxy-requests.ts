import { gunzipSync } from 'node:zlib'

import { AppError } from '@/lib/errors'
import { blockedUrlReason } from '@/lib/net/safe-outbound'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'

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

export const FIXED_UPSTREAMS = new Set(Object.values(UPSTREAM_BASE))

export const FORWARD_REQUEST_HEADERS = [
  'content-type',
  'accept',
  'anthropic-version',
  'anthropic-beta',
  'openai-beta',
  'openai-organization',
  'openai-project',
]

export type UpstreamFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export function isProxyProvider(value: string): value is ProxyProviderKind {
  return (PROXY_SUPPORTED_PROVIDERS as readonly string[]).includes(value)
}

export function resolveUpstreamUrl(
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
    throw new AppError(
      400,
      'provider_base_url_required',
      'Custom OpenAI provider requires a baseUrl',
    )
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
    throw new AppError(
      403,
      'provider_base_url_blocked',
      `Upstream host is not permitted: ${blocked}`,
    )
  }

  const cleanBase = stripTrailingSlashes(rawBase)
  const cleanSuffix = suffix.replace(/^\/+/u, '')

  return `${cleanBase}/${cleanSuffix}${search}`
}

export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null
  const match = /^Bearer\s+([^\s]+)$/iu.exec(header.trim())

  return match?.[1] ?? null
}

// The private Pi DM adapter may wrap a large JSON request to our own proxy.
// Decode only after authenticating the caller, before checking its selected
// model and usage limits. The upstream always receives the original JSON.
export function unpackChatRequest(raw: string): string {
  if (!raw.startsWith('{"ngertiinGzip":')) return raw
  const invalid = () => new AppError(400, 'invalid_chat_request', 'Invalid compressed chat request')

  if (raw.length > 524_288) throw invalid()
  try {
    const { ngertiinGzip, stream, model } = JSON.parse(raw) as Record<string, unknown>

    if (
      typeof ngertiinGzip !== 'string' ||
      stream !== true ||
      typeof model !== 'string' ||
      !model.trim()
    )
      throw invalid()
    const body = gunzipSync(Buffer.from(ngertiinGzip, 'base64'), {
      maxOutputLength: 524_288,
    }).toString('utf8')
    const request = JSON.parse(body) as Record<string, unknown>

    if (request.model !== model || request.stream !== true || !Array.isArray(request.messages))
      throw invalid()

    return body
  } catch {
    throw invalid()
  }
}

export function extractRequestedModel(
  rawBody: string | undefined,
  contentType: string | undefined,
): string | undefined {
  if (!rawBody || !contentType?.toLowerCase().includes('application/json')) return undefined
  try {
    const parsed = JSON.parse(rawBody) as { model?: unknown }

    return typeof parsed?.model === 'string' && parsed.model.trim()
      ? parsed.model.trim()
      : undefined
  } catch {
    return undefined
  }
}
