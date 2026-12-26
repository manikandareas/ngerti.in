import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { config } from '@/config'
import {
  assertProductionConfig,
  collectProductionConfigErrors,
} from '@/lib/production-config-guard'

import type { ServerConfig } from '@/lib/production-config-guard'

function validProductionConfig(overrides?: {
  nodeEnv?: string
  jwtSecret?: string
  runtimeKey?: string
  dbKey?: string
  publicBaseUrl?: string
  workspaceOrigin?: string
  publicBackendUrl?: string
  s3PublicEndpoint?: string
  resendApiKey?: string
  emailFrom?: string
  devLogOtp?: boolean
  localStack?: boolean
  devHttpPort?: number
  allowPrivateHosts?: boolean
  googleClientId?: string
  googleClientSecret?: string
  oidcIssuer?: string
  oidcClientId?: string
  oidcClientSecret?: string
}): ServerConfig {
  const validKey = randomBytes(32).toString('base64')

  return {
    ...config,
    nodeEnv: overrides?.nodeEnv ?? 'production',
    localStack: overrides?.localStack ?? false,
    auth: {
      ...config.auth,
      wwwOrigin: 'https://ngerti.in',
      jwtSecret: overrides && 'jwtSecret' in overrides ? overrides.jwtSecret : randomBytes(32).toString('hex'),
      publicBaseUrl: overrides?.publicBaseUrl ?? 'https://app.ngerti.in',
      workspaceOrigin:
        overrides && 'workspaceOrigin' in overrides
          ? overrides.workspaceOrigin
          : 'https://app.ngerti.in',
      google: {
        clientId: overrides?.googleClientId,
        clientSecret: overrides?.googleClientSecret,
      },
      oidc: {
        issuer: overrides?.oidcIssuer,
        clientId: overrides?.oidcClientId,
        clientSecret: overrides?.oidcClientSecret,
        name: 'SSO',
      },
    },
    email: {
      authFrom: undefined,
      notificationFrom: undefined,
      alertFrom: undefined,
      resendApiKey:
        overrides && 'resendApiKey' in overrides ? overrides.resendApiKey : 're_live_example_key',
      from:
        overrides && 'emailFrom' in overrides
          ? overrides.emailFrom
          : 'Ngertiin <noreply@ngerti.in>',
      devLogOtp: overrides?.devLogOtp ?? false,
    },
    server: {
      ...config.server,
      devHttpPort: overrides?.devHttpPort ?? 0,
    },
    agent: {
      ...config.agent,
      publicBackendUrl:
        overrides && 'publicBackendUrl' in overrides
          ? overrides.publicBackendUrl
          : 'https://app.ngerti.in',
    },
    fileTransfer: {
      ...config.fileTransfer,
      s3: {
        ...config.fileTransfer.s3,
        publicEndpoint:
          overrides && 's3PublicEndpoint' in overrides
            ? overrides.s3PublicEndpoint
            : 'https://files.ngerti.in',
      },
    },
    byos: {
      ...config.byos,
      database: {
        ...config.byos.database,
        encryptionKey: overrides && 'dbKey' in overrides ? overrides.dbKey : validKey,
      },
      outbound: {
        ...config.byos.outbound,
        allowPrivateHosts: overrides?.allowPrivateHosts ?? false,
      },
    },
    claudeCodePreview: {
      ...config.claudeCodePreview,
      tokenEncryptionKey:
        overrides && 'runtimeKey' in overrides ? overrides.runtimeKey : validKey,
      developmentControlKey: undefined,
      codexDevelopmentControlKey: undefined,
      developmentRuntimeEndpoint: undefined,
      codexDevelopmentRuntimeEndpoint: undefined,
    },
  }
}

describe('production config guard', () => {
  test('is a no-op outside NODE_ENV=production', () => {
    const devCfg = validProductionConfig({
      nodeEnv: 'development',
      jwtSecret: undefined,
      runtimeKey: undefined,
      publicBaseUrl: 'http://localhost:3000',
      devLogOtp: true,
      localStack: true,
      allowPrivateHosts: true,
    })

    expect(collectProductionConfigErrors(devCfg)).toEqual([])
    expect(() => assertProductionConfig(devCfg)).not.toThrow()
  })

  test('passes for a valid HTTPS production configuration', () => {
    const cfg = validProductionConfig()

    expect(collectProductionConfigErrors(cfg)).toEqual([])
    expect(() => assertProductionConfig(cfg)).not.toThrow()
  })

  test.each(['http://localhost', 'https://ngerti.in/demo', 'https://ngerti.in?x=1', '*'])(
    'rejects an invalid marketing origin %s',
    (origin) => {
      const cfg = validProductionConfig()

      cfg.auth.wwwOrigin = origin
      expect(() => assertProductionConfig(cfg)).toThrow('NGERTIIN_WWW_ORIGIN')
    },
  )

  test('accepts a 64-char hex 32-byte encryption key', () => {
    const hexKey = randomBytes(32).toString('hex')
    const cfg = validProductionConfig({ runtimeKey: hexKey, dbKey: hexKey })

    expect(collectProductionConfigErrors(cfg)).toEqual([])
  })

  test('rejects missing or weak secrets and missing runtime encryption key', () => {
    const cfg = validProductionConfig({
      jwtSecret: 'unit-test-jwt-secret',
      runtimeKey: undefined,
      dbKey: 'not-32-bytes',
    })
    const errors = collectProductionConfigErrors(cfg)

    expect(errors).toContain('NGERTIIN_JWT_SECRET must be at least 32 bytes')
    expect(errors).toContain('NGERTIIN_JWT_SECRET must not use a development placeholder')
    expect(errors).toContain('OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY is required in production')
    expect(errors).toContain(
      'DATABASE_CREDENTIAL_ENCRYPTION_KEY must decode to 32 bytes (64 hex or base64)',
    )
    expect(() => assertProductionConfig(cfg)).toThrow(/Refusing to start in production/)
  })

  test('rejects non-HTTPS or loopback public URLs and partial auth provider settings', () => {
    const insecureOrigin = ['http', '//app.ngerti.in'].join(':')
    const cfg = validProductionConfig({
      publicBaseUrl: insecureOrigin,
      workspaceOrigin: 'https://localhost:3000',
      s3PublicEndpoint: 'https://user:pass@files.ngerti.in',
      resendApiKey: 're_only_key',
      emailFrom: undefined,
      googleClientId: 'google-id-only',
      oidcIssuer: 'https://idp.example.com',
    })
    const errors = collectProductionConfigErrors(cfg)

    expect(errors).toContain('NGERTIIN_AUTH_BASE_URL must use https:// in production')
    expect(errors).toContain(
      'NGERTIIN_WORKSPACE_ORIGIN must not point to a loopback address in production',
    )
    expect(errors).toContain(
      'NGERTIIN_FILE_TRANSFER_S3_PUBLIC_ENDPOINT must not contain embedded credentials',
    )
    expect(errors).toContain(
      'RESEND_API_KEY and NGERTIIN_EMAIL_FROM must both be set to enable Email OTP',
    )
    expect(errors).toContain(
      'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must both be set',
    )
    expect(errors).toContain(
      'OIDC_ISSUER, OIDC_CLIENT_ID, and OIDC_CLIENT_SECRET must all be set together',
    )
  })

  test('rejects active development switches in production', () => {
    const cfg = validProductionConfig({
      devLogOtp: true,
      localStack: true,
      devHttpPort: 3818,
      allowPrivateHosts: true,
    })
    const errors = collectProductionConfigErrors(cfg)

    expect(errors).toContain('NGERTIIN_DEV_EMAIL_OTP_LOG must never be enabled in production')
    expect(errors).toContain('NGERTIIN_LOCAL_STACK must never be enabled in production')
    expect(errors).toContain('NGERTIIN_DEV_HTTP_PORT must be 0 in production')
    expect(errors).toContain('OUTBOUND_ALLOW_PRIVATE_HOSTS must never be enabled in production')
  })
})
