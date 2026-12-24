import { config } from '@/config'
import { AppError } from '@/lib/errors'

import type { ServerConfig } from '@/lib/production-config-guard'

export const isCloud = () => config.cloud?.enabled

export function assertCloudConfig(cfg: ServerConfig) {
  if (!cfg.cloud.enabled) return
  if (cfg.instance.mode !== 'multi_tenant' || cfg.instance.primaryTeamId)
    throw new Error('Cloud requires an independent multi-tenant instance')
  if (
    cfg.orgRuntime.url ||
    cfg.orgRuntime.authKey ||
    cfg.orgRuntime.required ||
    cfg.userSandbox.dockerProxyUrl ||
    cfg.cloudComputer.image
  )
    throw new Error('Cloud cannot share its application host with a runtime')
  rejectLegacyConfig(cfg)
  if (cfg.cloud.fixtures && !/^ngertiin_cloud_(test|staging)(_[a-z0-9]+)?$/.test(cfg.mongoDb))
    throw new Error('Synthetic grants require an isolated Cloud test or staging database')
  if (cfg.nodeEnv === 'production') {
    checkOrigins(cfg)
    checkSecrets(cfg)
    if (
      !cfg.mongoDb.startsWith('ngertiin_cloud_') ||
      !cfg.redis.enabled ||
      !cfg.redis.password ||
      !cfg.redis.host ||
      !cfg.auth.jwtSecret ||
      cfg.admin.teamId
    )
      throw new Error('Cloud requires isolated storage, credentials and no legacy admin team')
  }
}

function rejectLegacyConfig(cfg: ServerConfig) {
  if (
    cfg.box.instabox ||
    cfg.box.billingUrl ||
    cfg.box.defaultVcpuLimit !== undefined ||
    cfg.box.defaultMonthlyHours !== undefined ||
    cfg.voice.openaiApiKey
  )
    throw new Error('Cloud cannot use legacy Box, billing or voice configuration')
}

function checkOrigins(cfg: ServerConfig) {
  const origin = cfg.auth.workspaceOrigin

  if (
    !origin ||
    new URL(origin).origin !== origin ||
    !origin.startsWith('https://') ||
    cfg.auth.publicBaseUrl !== origin ||
    cfg.agent.publicBackendUrl !== origin
  )
    throw new Error('Cloud requires an explicit, matching HTTPS workspace, auth and backend origin')
}

function checkSecrets(cfg: ServerConfig) {
  const origin = cfg.auth.workspaceOrigin
  const upload = cfg.fileTransfer.s3
  const stores = [upload.bucket, cfg.skillsStore.s3.bucket, cfg.journal.s3Bucket]
  const secrets = [
    cfg.auth.jwtSecret,
    cfg.claudeCodePreview.tokenEncryptionKey,
    cfg.byos.database.encryptionKey,
    cfg.journal.hmacKey,
    cfg.redis.password,
  ]

  if (
    !upload.publicEndpoint ||
    new URL(upload.publicEndpoint).origin === origin ||
    !upload.accessKeyId ||
    !upload.secretAccessKey ||
    stores.some((value) => !value) ||
    new Set(stores).size !== stores.length ||
    secrets.some((value) => !value) ||
    new Set(secrets).size !== secrets.length
  )
    throw new Error(
      'Cloud requires a separate upload origin, distinct buckets and independent credentials',
    )
}

export function rejectLegacyInCloud() {
  if (isCloud()) throw new AppError(404, 'not_found', 'This service is unavailable')
}
