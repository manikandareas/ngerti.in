// Isolated provider credential slot helpers for Org VPS Runtime (P1.2).
//
// Each Org Subscription ProviderConnection gets an isolated credential home
// directory under `<NGERTIIN_PROVIDERS_DIR>/<connectionId>/home` (mode 0700,
// credential files 0600). The ACP adapter process receives provider-specific
// auth paths scoped exclusively to its connection slot, while agent shell and
// workspace tool executions run under a separate session/workspace HOME and
// never inherit provider slot directories, raw API keys, or proxy tokens.
import { chmodSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const DEFAULT_PROVIDERS_DIR = '/var/lib/ngertiin/providers'

// Strictly accept opaque UUIDs or safe alphanumeric slot identifiers; reject
// path separators, dots, whitespace, and control characters to block traversal.
const SAFE_SLOT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u

/** Environment variables that hold provider credentials or proxy tokens and must never enter agent shells. */
export const SHELL_REDACTED_ENV_KEYS = new Set([
  'NGERTIIN_PROVIDER_CONNECTION_ID',
  'NGERTIIN_PROVIDER_SLOT_HOME',
  'NGERTIIN_PROVIDERS_DIR',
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

export function resolveProvidersRoot(runtimeEnv = process.env) {
  return resolve(runtimeEnv.NGERTIIN_PROVIDERS_DIR || DEFAULT_PROVIDERS_DIR)
}

export function assertValidSlotId(connectionId) {
  if (typeof connectionId !== 'string' || !SAFE_SLOT_ID.test(connectionId)) {
    throw new Error('Invalid provider connection slot identifier')
  }
  return connectionId
}

/**
 * Ensures `<providersRoot>/<connectionId>/home` exists with mode 0700 and is not a symlink.
 * Returns the absolute path to the slot home directory.
 */
export function ensureProviderSlotHome(connectionId, runtimeEnv = process.env) {
  const safeId = assertValidSlotId(connectionId)
  const root = resolveProvidersRoot(runtimeEnv)
  const slotDir = join(root, safeId)
  const slotHome = join(slotDir, 'home')

  for (const dir of [root, slotDir, slotHome]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const stat = lstatSync(dir)
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`Provider slot path must be a real directory: ${dir}`)
    }
    try {
      chmodSync(dir, 0o700)
    } catch {
      /* Non-owner mounted root may already enforce mode; slot subdirectories still get 0700. */
    }
  }

  const realRoot = realpathSync(root)
  const realHome = realpathSync(slotHome)
  if (!realHome.startsWith(`${realRoot}/`)) {
    throw new Error('Provider slot home escaped providers root')
  }

  return slotHome
}

/**
 * Returns provider-specific credential home environment variables for an ACP
 * adapter process bound to `connectionId`. Never inherits another slot's home.
 */
export function providerSlotAdapterEnv(provider, connectionId, runtimeEnv = process.env) {
  if (!connectionId) return {}
  const slotHome = ensureProviderSlotHome(connectionId, runtimeEnv)

  switch (provider) {
    case 'codex': {
      const codexHome = join(slotHome, '.codex')
      mkdirSync(codexHome, { recursive: true, mode: 0o700 })
      chmodSync(codexHome, 0o700)
      return {
        NGERTIIN_PROVIDER_SLOT_HOME: slotHome,
        CODEX_HOME: codexHome,
      }
    }
    case 'claude-code': {
      const claudeDir = join(slotHome, '.claude')
      mkdirSync(claudeDir, { recursive: true, mode: 0o700 })
      chmodSync(claudeDir, 0o700)
      return {
        NGERTIIN_PROVIDER_SLOT_HOME: slotHome,
        CLAUDE_CONFIG_DIR: claudeDir,
      }
    }
    case 'opencode': {
      const dataDir = join(slotHome, '.local', 'share')
      const configDir = join(slotHome, '.config')
      for (const dir of [dataDir, configDir, join(dataDir, 'opencode'), join(configDir, 'opencode')]) {
        mkdirSync(dir, { recursive: true, mode: 0o700 })
        chmodSync(dir, 0o700)
      }
      return {
        NGERTIIN_PROVIDER_SLOT_HOME: slotHome,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        XDG_DATA_HOME: dataDir,
        XDG_CONFIG_HOME: configDir,
      }
    }
    case 'pi': {
      const piDir = join(slotHome, '.pi', 'agent')
      mkdirSync(piDir, { recursive: true, mode: 0o700 })
      chmodSync(piDir, 0o700)
      return {
        NGERTIIN_PROVIDER_SLOT_HOME: slotHome,
        PI_CODING_AGENT_DIR: piDir,
      }
    }
    default:
      return {
        NGERTIIN_PROVIDER_SLOT_HOME: slotHome,
      }
  }
}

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

/**
 * Strips provider credential variables, raw API keys, proxy tokens, and any env
 * value pointing inside `<providersRoot>` from an agent shell environment.
 */
export function sanitizeShellEnv(env, runtimeEnv = process.env) {
  const providersRoot = resolveProvidersRoot(runtimeEnv)
  const cleaned = {}

  for (const [key, value] of Object.entries(env ?? {})) {
    if (typeof value !== 'string') continue
    if (SHELL_REDACTED_ENV_KEYS.has(key)) continue
    if (value === providersRoot || value.startsWith(`${providersRoot}/`)) continue
    cleaned[key] = value
  }

  return cleaned
}
