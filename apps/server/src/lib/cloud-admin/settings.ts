import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'

import { closed } from './audit'

export const ownerFactor = createSealer({
  subject: 'Cloud Owner MFA',
  keyEnvs: ['NGERTIIN_CLOUD_OWNER_MFA_KEY'],
  keyId: () => 'owner-v1',
  recovery: 'Check private admin configuration',
})

export function privateConfig() {
  const { origin, ownerId, mfaKey, port } = config.cloudAdmin

  if (
    !config.cloud.enabled ||
    config.instance.mode !== 'multi_tenant' ||
    !origin ||
    !ownerId ||
    !/^[a-f0-9]{24}$/.test(ownerId) ||
    !mfaKey ||
    !/^[a-f0-9]{64}$/.test(mfaKey)
  )
    throw closed()
  const { url, local } = checkedOrigin(origin)

  requireSeparateKey(mfaKey)
  const listen = Number(port ?? (local ? url.port : 3010))

  if (!Number.isInteger(listen) || listen < 1024 || listen > 65535) throw closed()

  return {
    ownerId,
    origin,
    host: url.host,
    local,
    port: listen,
    cookie: local ? 'ngertiin_owner_dev' : '__Host-ngertiin-owner',
  }
}

function checkedOrigin(origin: string) {
  const url = new URL(origin)
  const local =
    url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    config.nodeEnv !== 'production' &&
    config.cloud.fixtures
  const forbidden = [
    config.auth.publicBaseUrl,
    config.auth.workspaceOrigin,
    config.fileTransfer.s3.publicEndpoint,
  ]

  if (
    url.origin !== origin ||
    (!local && url.protocol !== 'https:') ||
    forbidden.some(
      (v) => v && new URL(v).hostname === url.hostname && (!local || new URL(v).origin === origin),
    )
  )
    throw closed()

  return { url, local }
}

function requireSeparateKey(mfaKey: string) {
  if (
    [
      config.byos.database.encryptionKey,
      config.auth.jwtSecret,
      config.claudeCodePreview.tokenEncryptionKey,
      config.journal.hmacKey,
      config.redis.password,
    ].includes(mfaKey)
  )
    throw closed()
}
