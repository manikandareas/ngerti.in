import type { config as appConfig } from '@/config'

export type ServerConfig = typeof appConfig

const MIN_SECRET_BYTES = 32
const WEAK_PLACEHOLDERS = new Set([
  'changeme',
  'change-me',
  'dev',
  'dev-secret',
  'development',
  'local-jwt-secret',
  'password',
  'replace-me',
  'secret',
  'test-secret',
  'unit-test-jwt-secret',
])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0'])

function isValid32ByteKey(raw: string): boolean {
  const trimmed = raw.trim()

  if (!trimmed) return false
  if (/^[a-f0-9]{64}$/i.test(trimmed)) return true
  // Reject non-base64 noise before Buffer.from silently skips invalid characters.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) return false

  return Buffer.from(trimmed, 'base64').length === 32
}

function validateHttpsUrl(name: string, value: string, errors: string[]): void {
  let parsed: URL

  try {
    parsed = new URL(value)
  } catch {
    errors.push(`${name} must be a valid https:// URL`)

    return
  }
  if (parsed.protocol !== 'https:') {
    errors.push(`${name} must use https:// in production`)
  }
  if (parsed.username || parsed.password) {
    errors.push(`${name} must not contain embedded credentials`)
  }
  if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    errors.push(`${name} must not point to a loopback address in production`)
  }
}

function validateSecrets(cfg: ServerConfig, errors: string[]): void {
  const jwtSecret = cfg.auth.jwtSecret?.trim()

  if (!jwtSecret) {
    errors.push('NGERTIIN_JWT_SECRET is required in production')
  } else {
    if (Buffer.byteLength(jwtSecret, 'utf8') < MIN_SECRET_BYTES) {
      errors.push(`NGERTIIN_JWT_SECRET must be at least ${String(MIN_SECRET_BYTES)} bytes`)
    }
    if (WEAK_PLACEHOLDERS.has(jwtSecret.toLowerCase())) {
      errors.push('NGERTIIN_JWT_SECRET must not use a development placeholder')
    }
  }

  const runtimeKey = cfg.claudeCodePreview.tokenEncryptionKey

  if (!runtimeKey) {
    errors.push('OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY is required in production')
  } else if (!isValid32ByteKey(runtimeKey)) {
    errors.push('OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY must decode to 32 bytes (64 hex or base64)')
  }

  if (cfg.byos.database.encryptionKey && !isValid32ByteKey(cfg.byos.database.encryptionKey)) {
    errors.push('DATABASE_CREDENTIAL_ENCRYPTION_KEY must decode to 32 bytes (64 hex or base64)')
  }
}

function validateOrigins(cfg: ServerConfig, errors: string[]): void {
  validateHttpsUrl('NGERTIIN_AUTH_BASE_URL', cfg.auth.publicBaseUrl, errors)
  if (cfg.auth.workspaceOrigin) {
    validateHttpsUrl('NGERTIIN_WORKSPACE_ORIGIN', cfg.auth.workspaceOrigin, errors)
  }
  if (cfg.auth.wwwOrigin) {
    validateHttpsUrl('NGERTIIN_WWW_ORIGIN', cfg.auth.wwwOrigin, errors)
    if (URL.parse(cfg.auth.wwwOrigin)?.origin !== cfg.auth.wwwOrigin)
      errors.push('NGERTIIN_WWW_ORIGIN must be an origin without a path, query or fragment')
  }
  if (cfg.agent.publicBackendUrl) {
    validateHttpsUrl('NGERTIIN_PUBLIC_BACKEND_URL', cfg.agent.publicBackendUrl, errors)
  }
  if (cfg.fileTransfer.s3.publicEndpoint) {
    validateHttpsUrl(
      'NGERTIIN_FILE_TRANSFER_S3_PUBLIC_ENDPOINT',
      cfg.fileTransfer.s3.publicEndpoint,
      errors,
    )
  }
}

function validateAuthProviders(cfg: ServerConfig, errors: string[]): void {
  if (Boolean(cfg.email.resendApiKey) !== Boolean(cfg.email.from)) {
    errors.push('RESEND_API_KEY and NGERTIIN_EMAIL_FROM must both be set to enable Email OTP')
  }

  if (Boolean(cfg.auth.google.clientId) !== Boolean(cfg.auth.google.clientSecret)) {
    errors.push('GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must both be set')
  }

  const oidcParts = [cfg.auth.oidc.issuer, cfg.auth.oidc.clientId, cfg.auth.oidc.clientSecret]
  const setOidcCount = oidcParts.filter(Boolean).length

  if (setOidcCount > 0 && setOidcCount < oidcParts.length) {
    errors.push('OIDC_ISSUER, OIDC_CLIENT_ID, and OIDC_CLIENT_SECRET must all be set together')
  }
}

function validateDevelopmentSwitchesDisabled(cfg: ServerConfig, errors: string[]): void {
  if (cfg.email.devLogOtp) {
    errors.push('NGERTIIN_DEV_EMAIL_OTP_LOG must never be enabled in production')
  }
  if (cfg.localStack) {
    errors.push('NGERTIIN_LOCAL_STACK must never be enabled in production')
  }
  if (cfg.server.devHttpPort !== 0) {
    errors.push('NGERTIIN_DEV_HTTP_PORT must be 0 in production')
  }
  if (cfg.byos.outbound.allowPrivateHosts) {
    errors.push('OUTBOUND_ALLOW_PRIVATE_HOSTS must never be enabled in production')
  }
  if (
    cfg.claudeCodePreview.developmentControlKey ||
    cfg.claudeCodePreview.codexDevelopmentControlKey ||
    cfg.claudeCodePreview.developmentRuntimeEndpoint ||
    cfg.claudeCodePreview.codexDevelopmentRuntimeEndpoint
  ) {
    errors.push('Development runtime overrides must not be active in production')
  }
}

/**
 * Collects production configuration mistakes that must block server startup
 * instead of surfacing later on first sign-in, runtime pairing, or file transfer.
 * Returns an empty list outside `NODE_ENV=production`.
 */
export function collectProductionConfigErrors(cfg: ServerConfig): string[] {
  if (cfg.nodeEnv !== 'production') return []

  const errors: string[] = []

  validateSecrets(cfg, errors)
  validateOrigins(cfg, errors)
  validateAuthProviders(cfg, errors)
  validateDevelopmentSwitchesDisabled(cfg, errors)

  return errors
}

/** Fails startup loudly in `NODE_ENV=production` when security-critical config is invalid. */
export function assertProductionConfig(cfg: ServerConfig): void {
  const errors = collectProductionConfigErrors(cfg)

  if (errors.length === 0) return
  throw new Error(
    `Refusing to start in production with invalid configuration:\n- ${errors.join('\n- ')}`,
  )
}
