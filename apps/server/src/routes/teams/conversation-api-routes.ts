// Domain resources use their canonical team REST handlers. Unlike the
// selected-credential routes above, these requests must continue through the
// normal team router so validation, role checks, serialization, and auditing
// stay identical for Desktop and conversation callers.
const CANONICAL_ROUTES: { method: string; path: RegExp }[] = [
  { method: 'GET', path: /^\/members(?:\/[^/]+)?$/u },
  { method: 'GET', path: /^\/personal-credentials\/[^/]+\/token$/u },
  { method: 'POST', path: /^\/composio\/execute$/u },
  { method: '*', path: /^\/agent-triggers(?:\/|$)/u },
  { method: '*', path: /^\/knowledge(?:\/|$)/u },
  { method: '*', path: /^\/instructions(?:\/|$)/u },
  { method: 'GET', path: /^\/connectors\/?$/u },
]

export function conversationTeamApiPathAllowed(_method: string, _path: string): boolean {
  return false
}

export function conversationCanonicalTeamApiPathAllowed(method: string, path: string): boolean {
  const normalizedMethod = method.toUpperCase()

  return (
    CANONICAL_ROUTES.some(
      (route) =>
        (route.method === '*' || route.method === normalizedMethod) && route.path.test(path),
    )
  )
}

export function conversationTeamApiRoute(
  method: string,
  path: string,
): 'session' | 'canonical' | null {
  if (conversationTeamApiPathAllowed(method, path)) return 'session'
  if (conversationCanonicalTeamApiPathAllowed(method, path)) return 'canonical'

  return null
}

export function dashboardPanelTeamApiRoute(_method: string, _path: string): null {
  return null
}
