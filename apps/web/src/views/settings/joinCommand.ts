export type BoxJoin = { token: string; expiresAt: string; apiUrl: string | null }

/** Install from the selected self-hosted backend, never an external service. */
export function joinCommand(join: BoxJoin): string {
  const api = join.apiUrl?.replace(/\/$/, '')

  if (!api) return 'Configure a server URL before joining a computer.'

  return `curl -fsSL ${api}/cli/install | sh -s -- --join ${join.token} --api-url ${api}`
}
