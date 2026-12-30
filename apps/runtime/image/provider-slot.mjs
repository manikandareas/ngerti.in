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

/** Strips provider credential variables, raw API keys, and proxy tokens from an agent shell environment. */
export function sanitizeShellEnv(env) {
  const cleaned = {}

  for (const [key, value] of Object.entries(env ?? {})) {
    if (typeof value !== 'string') continue
    if (SHELL_REDACTED_ENV_KEYS.has(process.platform === 'win32' ? key.toUpperCase() : key)) continue
    cleaned[key] = value
  }

  return cleaned
}
