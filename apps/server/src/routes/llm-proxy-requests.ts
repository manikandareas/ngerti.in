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
