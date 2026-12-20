/** Use a private server, separate from the owner's own OpenCode service. */
export const OPENCODE_AUTH_LIST = ['auth', 'list', '--standalone', '--format', 'json']

/** Free model availability does not establish an account connection. */
export function parseOpenCodeAuthList(output: string): {
  loggedIn: boolean | null
  account?: string
} {
  try {
    const integrations: unknown = JSON.parse(output)

    if (!Array.isArray(integrations)) return { loggedIn: null }
    for (const integration of integrations) {
      if (!Array.isArray(integration?.connections)) continue
      if (
        !integration.connections.some(
          (item: unknown) =>
            item &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            Object.keys(item).length > 0,
        )
      )
        continue
      const name = typeof integration.name === 'string' && integration.name.trim()

      return { loggedIn: true, ...(name ? { account: name } : {}) }
    }

    return { loggedIn: false }
  } catch {
    return { loggedIn: null }
  }
}

/** OpenCode 1.x has no JSON listing. Inspect only the runtime's isolated credentials. */
export function hasOpenCodeLogin(record: Record<string, unknown> | null) {
  return Object.values(record ?? {}).some((value) => {
    if (!value || typeof value !== 'object') return false
    const { type, key, access, refresh, expires } = value as Record<string, unknown>

    if (type === 'api') return typeof key === 'string' && key.trim().length > 0

    return (
      type === 'oauth' &&
      ((typeof refresh === 'string' && refresh.trim().length > 0) ||
        (typeof access === 'string' &&
          access.trim().length > 0 &&
          typeof expires === 'number' &&
          expires > Date.now()))
    )
  })
}
