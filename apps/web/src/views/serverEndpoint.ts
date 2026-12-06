const LOOPBACK_PREFIX = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/.*)?$/i
const HOST_PORT_PREFIX = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:]+\]):\d+(?:\/.*)?$/i
const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:/i

/**
 * Normalizes a user-entered Ngertiin server address into a clean origin.
 * Bare public hostnames (for example `demo.ngerti.in`) default to `https://`,
 * while bare loopback addresses default to `http://`. Rejects non-HTTP(S)
 * schemes, missing hostnames, and embedded credentials.
 */
export function normalizeServerEndpoint(raw: string): string | null {
  const trimmed = raw.trim()

  if (!trimmed || /\s/.test(trimmed)) return null

  const hasExplicitScheme =
    trimmed.includes('://') ||
    (SCHEME_PREFIX.test(trimmed) && !LOOPBACK_PREFIX.test(trimmed) && !HOST_PORT_PREFIX.test(trimmed))
  const defaultProtocol = LOOPBACK_PREFIX.test(trimmed) ? 'http' : 'https'
  const candidate = hasExplicitScheme ? trimmed : `${defaultProtocol}://${trimmed}`

  let parsed: URL

  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (!parsed.hostname || parsed.username || parsed.password) return null

  return parsed.origin
}

/** Formats a saved server origin for display without throwing on malformed input. */
export function formatServerHost(origin: string): string {
  try {
    return new URL(origin).host || origin
  } catch {
    return origin
  }
}
