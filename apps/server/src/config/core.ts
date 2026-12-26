import { bool, boundedInt, optional, optionalList, required } from './env'

// Process identity, datastore, admin access, sign-in and the dev TLS pair —
// the settings the process cannot boot without.
export function coreConfig() {
  const publicBaseUrl = (optional('NGERTIIN_AUTH_BASE_URL') ?? optional('NGERTIIN_PUBLIC_URL') ?? `http://localhost:${String(process.env.PORT ?? 3000)}`).replace(/\/$/, '')
  const workspaceOrigin = optional('NGERTIIN_WORKSPACE_ORIGIN')
  const authOrigin = new URL(workspaceOrigin ?? publicBaseUrl)

  return {
    port: Number(process.env.PORT ?? 3000),
    host: optional('NGERTIIN_BIND_HOST'),
    // Node runtime environment. Used to gate dev-only middleware; strict equality
    // to 'development' means an unset value reads as non-development (prod-safe).
    nodeEnv: optional('NODE_ENV'),
    // Injected by the local dev launcher; never applies to production backends.
    devLauncherPid:
      process.env.NODE_ENV === 'production' ? undefined : optional('NGERTIIN_DEV_LAUNCHER_PID'),
    // Set by deploy/compose and `bun run dev`: runtimes on this machine or the
    // compose network count as internal. Never applies to production backends.
    localStack: process.env.NODE_ENV !== 'production' && bool('NGERTIIN_LOCAL_STACK', false),
    // Pod name in k8s (injected by the platform); unset on a dev machine. Used to
    // derive a stable replica identity for the redis pub/sub channel.
    hostname: optional('HOSTNAME'),
    mongoUri: required('MONGODB_URI'),
    mongoDb: process.env.MONGODB_DB ?? 'atlas',
    admin: {
      // Admin access = membership in this team. No default: unset denies admin
      // access rather than handing it to whichever team a hardcoded id named.
      teamId: optional('ATLAS_ADMIN_TEAM_ID'),
      cookieNames: optionalList('ATLAS_ADMIN_COOKIE_NAMES'),
    },
    auth: {
      jwtSecret: optional('NGERTIIN_JWT_SECRET') ?? optional('JWT_SECRET_KEY'),
      publicBaseUrl,
      workspaceOrigin,
      // The marketing site (apps/www), allowed to call POST /waitlist on Cloud.
      wwwOrigin: optional('NGERTIIN_WWW_ORIGIN')?.replace(/\/$/, ''),
      // Browser-facing OAuth authorize base (e.g. https://localhost, which
      // proxies /oauth/authorize* to the API). Empty = same as publicBaseUrl.
      oauthAuthorizeBaseUrl: optional('NGERTIIN_OAUTH_AUTHORIZE_BASE_URL')?.replace(/\/$/, ''),
      // ES256 conversation tokens from a dedicated internal issuer, kept apart
      // from the cloud federation issuer. With no key set they stay HS256.
      internalTokens: {
        // Defaults to `<publicBaseUrl>/internal`.
        issuer: optional('NGERTIIN_INTERNAL_TOKEN_ISSUER')?.replace(/\/$/, ''),
        // Production: an AWS KMS ECC_NIST_P256 SIGN_VERIFY key, so the private
        // key never enters this process. Wins over the local key.
        kmsKeyId: optional('NGERTIIN_INTERNAL_TOKEN_KMS_KEY_ID'),
        kmsRegion: optional('NGERTIIN_INTERNAL_TOKEN_KMS_REGION'),
        // Or a Cloud KMS EC_SIGN_P256_SHA256 key version (full resource name),
        // called with Application Default Credentials. Set only one KMS.
        gcpKmsKeyVersion: optional('NGERTIIN_INTERNAL_TOKEN_GCP_KMS_KEY_VERSION'),
        // Self-hosted / dev: a PKCS#8 P-256 private key PEM, base64-encoded.
        privateKeyBase64: optional('NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64'),
        // Public key PEMs (base64, comma-separated) still served and accepted
        // after a rotation, until tokens signed with them have expired.
        previousPublicKeysBase64: optionalList('NGERTIIN_INTERNAL_TOKEN_PREVIOUS_PUBLIC_KEYS_BASE64'),
      },
      apple: {
        clientId: optional('APPLE_OAUTH_CLIENT_ID'),
        teamId: optional('APPLE_OAUTH_TEAM_ID'),
        keyId: optional('APPLE_OAUTH_KEY_ID'),
        privateKey: optional('APPLE_OAUTH_PRIVATE_KEY'),
      },
      google: {
        clientId: optional('GOOGLE_OAUTH_CLIENT_ID'),
        clientSecret: optional('GOOGLE_OAUTH_CLIENT_SECRET'),
      },
      // Any OpenID Connect provider (e.g. Logto); endpoints come from its discovery document.
      oidc: {
        issuer: optional('OIDC_ISSUER')?.replace(/\/$/, ''),
        clientId: optional('OIDC_CLIENT_ID'),
        clientSecret: optional('OIDC_CLIENT_SECRET'),
        name: optional('OIDC_DISPLAY_NAME') ?? 'SSO',
      },
    },
    // Passkeys as a second factor (lib/identity/mfa-passkeys.ts). The RP ID is the
    // domain passkeys belong to; the origins are where a ceremony may run: the
    // website, plus `android:apk-key-hash:…` for the Android app.
    webauthn: {
      rpId: optional('WEBAUTHN_RP_ID') ?? authOrigin.hostname,
      origins: (optional('WEBAUTHN_ORIGINS') ?? authOrigin.origin)
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    },
    email: {
      // Resend key and `from` must both be set for email OTP sign-in; `from`
      // must use a domain verified in Resend.
      resendApiKey: optional('RESEND_API_KEY'),
      from: optional('NGERTIIN_EMAIL_FROM'),
      authFrom: optional('NGERTIIN_AUTH_EMAIL_FROM'),
      notificationFrom: optional('NGERTIIN_CLOUD_NOTIFICATION_FROM'),
      alertFrom: optional('NGERTIIN_CLOUD_ALERT_FROM'),
      // Local stacks only: print sign-in codes to the log instead of sending them.
      devLogOtp: process.env.NODE_ENV !== 'production' && bool('NGERTIIN_DEV_EMAIL_OTP_LOG', false),
    },
    server: {
      tlsCertPath: optional('ATLAS_DEV_TLS_CERT'),
      tlsKeyPath: optional('ATLAS_DEV_TLS_KEY'),
      // Local stacks only: a second, plain-HTTP listener for local containers
      // that cannot trust the dev TLS certificate. 0 = off.
      devHttpPort:
        process.env.NODE_ENV === 'production'
          ? 0
          : boundedInt('NGERTIIN_DEV_HTTP_PORT', 0, { min: 0, max: 65_535 }),
    },
  }
}

export function protectedReportUrl() {
  return process.env.NODE_ENV === 'development' ? process.env.NGERTIIN_PROTECTED_REPORT_URL : undefined
}
