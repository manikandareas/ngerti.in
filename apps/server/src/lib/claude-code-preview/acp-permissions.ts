export type OpenAbPermissionOption = {
  optionId: string
  name: string
  kind: string
}

export type OpenAbPermissionRequest = {
  sessionId: string
  toolCall: {
    toolCallId: string
    title: string
    rawInput?: unknown
  }
  options: OpenAbPermissionOption[]
  /** How long the runtime keeps the turn alive for a decision; absent on an older runtime. */
  waitMs?: number
}

export type OpenAbPermissionOutcome = {
  outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' }
}

export type OpenAbPermissionHandler = (
  request: OpenAbPermissionRequest,
) => Promise<OpenAbPermissionOutcome>

export function supportsPermissionRelay(initializeResult: unknown): boolean {
  if (!initializeResult || typeof initializeResult !== 'object') return false
  const capabilities = (initializeResult as Record<string, unknown>).agentCapabilities

  if (!capabilities || typeof capabilities !== 'object') return false
  const meta = (capabilities as Record<string, unknown>)._meta

  return (
    Boolean(meta) &&
    typeof meta === 'object' &&
    (meta as Record<string, unknown>)['dev.openab/permissionRelay'] === true
  )
}

function runtimeCapability(initializeResult: Record<string, unknown>, name: string) {
  return (initializeResult.agentCapabilities as { _meta?: Record<string, unknown> } | undefined)
    ?._meta?.[name]
}

export function supportsProjectTerminals(initialized: Record<string, unknown>) {
  return ['runtimeTerminal', 'runtimeTerminalCwd', 'runtimeTerminalSessions'].every(
    (name) => runtimeCapability(initialized, 'dev.openab/' + name) === true,
  )
}

export const supportsRuntimeAuthority = (initializeResult: Record<string, unknown>) =>
  runtimeCapability(initializeResult, 'dev.openab/sessionAuthority') === 2

/** The runtime accepts `_openab/session/credentials` while a turn runs. */
export const supportsCredentialRefresh = (initializeResult: Record<string, unknown>) =>
  runtimeCapability(initializeResult, 'dev.openab/credentialRefresh') === true
