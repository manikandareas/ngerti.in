// Credential redaction for agent shells. Provider sign-ins live in the computer's
// own home; agent shell and workspace tool executions never inherit raw API keys,
// proxy tokens, or the adapter's credential paths.

/** Environment variables that hold provider credentials or proxy tokens and must never enter agent shells. */
export const SHELL_REDACTED_ENV_KEYS = new Set([
  'NGERTIIN_LLM_PROXY_TOKEN',
  'NGERTIIN_LLM_PROXY_URL',
  'CODEX_HOME',
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'OPENAB_ACP_AUTH_KEY',
  'OPENAB_ACP_CONTROL_KEY',
  'NGERTIIN_ORG_RUNTIME_AUTH_KEY',
  'NGERTIIN_RUNTIME_AUTH_KEY',
])

/**
 * Points a harness at the control-plane LLM proxy for an API-key connection
 * (`NGERTIIN_LLM_PROXY_URL` ends with the proxy provider). The raw API key never
 * reaches the runtime; the per-run token is the only credential. Null when the
 * session has no proxy binding or the harness cannot use that proxy provider.
 */
export function llmProxyAdapterEnv(provider, sessionEnv) {
  const url = sessionEnv?.NGERTIIN_LLM_PROXY_URL
  const token = sessionEnv?.NGERTIIN_LLM_PROXY_TOKEN
  if (typeof url !== 'string' || !url || typeof token !== 'string' || !token) return null
  // Claude Code sends ANTHROPIC_AUTH_TOKEN as `Authorization: Bearer`, which the proxy expects.
  if (provider === 'claude-code' && url.endsWith('/anthropic-api'))
    return { ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: token }
  return null
}

/** Strips provider credential variables, raw API keys, and proxy tokens from an agent shell environment. */
export function sanitizeShellEnv(env) {
  const cleaned = {}

  for (const [key, value] of Object.entries(env ?? {})) {
    if (typeof value !== 'string') continue
    if (SHELL_REDACTED_ENV_KEYS.has(key)) continue
    cleaned[key] = value
  }

  return cleaned
}
