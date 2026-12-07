import { randomBytes, randomUUID } from 'node:crypto'

import { config } from '@/config'
import { userSandboxRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { deriveRuntimeControlKey } from '@/lib/claude-code-preview/runtime-control-key'
import {
  sealRuntimeAuthKey,
  storedAuthKey,
} from '@/lib/claude-code-preview/runtime-registry-credentials'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { assertSafeSandboxNetwork, createDockerProxyClient } from './docker-client'
import { defaultUserSandboxStore } from './store'
import {
  userSandboxContainerName,
  userSandboxHealthUrl,
  userSandboxInternalUrl,
  userSandboxVolumeName,
} from './types'

import type { DockerProxyClient } from './docker-client'
import type { UserSandboxStore } from './store'
import type { UserSandboxDoc, UserSandboxQuotas } from './types'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

const SANDBOX_SWEEP_INTERVAL_MS = 60_000
const SANDBOX_WAKE_TIMEOUT_MS = 30_000
const SANDBOX_WAKE_POLL_MS = 350

export type SandboxOrchestratorConfig = {
  dockerProxyUrl?: string
  image?: string
  network: string
  backendUrl: string
  quotas: UserSandboxQuotas
  idlePauseMs: number
  offboardRetentionDays: number
}

export type SandboxOrchestratorDeps = {
  config: SandboxOrchestratorConfig
  store: UserSandboxStore
  docker?: DockerProxyClient
  probeHealth?: (healthUrl: string) => Promise<boolean>
  sealAuthKey?: typeof sealRuntimeAuthKey
  unsealAuthKey?: typeof storedAuthKey
  isBusy?: (teamId: string, userId: string) => Promise<boolean>
  now?: () => Date
  wakeTimeoutMs?: number
  wakePollMs?: number
}

const inflightWakes = new Map<string, Promise<UserSandboxDoc>>()

function defaultConfig(): SandboxOrchestratorConfig {
  return {
    dockerProxyUrl: config.userSandbox.dockerProxyUrl,
    image: config.userSandbox.image,
    network: config.userSandbox.network,
    backendUrl: config.agent.backendUrl ?? config.auth.publicBaseUrl,
    quotas: {
      cpus: config.userSandbox.cpus,
      memoryMb: config.userSandbox.memoryMb,
      pidsLimit: config.userSandbox.pidsLimit,
      diskMb: config.userSandbox.diskMb,
    },
    idlePauseMs: config.userSandbox.idlePauseMs,
    offboardRetentionDays: config.userSandbox.offboardRetentionDays,
  }
}

async function defaultProbeHealth(healthUrl: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2_000)

  try {
    const response = await fetch(healthUrl, { method: 'GET', signal: controller.signal })

    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export function defaultSandboxOrchestratorDeps(): SandboxOrchestratorDeps {
  return {
    config: defaultConfig(),
    store: defaultUserSandboxStore,
    probeHealth: defaultProbeHealth,
    sealAuthKey: sealRuntimeAuthKey,
    unsealAuthKey: storedAuthKey,
    isBusy: async () => false,
    now: () => new Date(),
  }
}

export function isUserSandboxConfigured(cfg: SandboxOrchestratorConfig = defaultConfig()): boolean {
  return Boolean(cfg.dockerProxyUrl && cfg.image)
}

function getDockerClient(deps: SandboxOrchestratorDeps): DockerProxyClient {
  if (deps.docker) return deps.docker
  if (!deps.config.dockerProxyUrl || !deps.config.image) {
    throw new AppError(
      503,
      'user_sandbox_unavailable',
      'Per-user VPS sandboxes are not enabled on this deployment. Configure NGERTIIN_DOCKER_PROXY_URL and NGERTIIN_USER_SANDBOX_IMAGE, or choose a Local Mac or API-key provider.',
    )
  }

  return createDockerProxyClient(deps.config.dockerProxyUrl)
}

async function waitForSandboxHealthy(
  healthUrl: string,
  probe: (url: string) => Promise<boolean>,
  timeoutMs: number,
  pollMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (await probe(healthUrl)) return
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
  throw new AppError(
    503,
    'user_sandbox_wake_timeout',
    'Your personal VPS sandbox took too long to wake up. Retry shortly.',
  )
}

function endpointForSandbox(
  doc: UserSandboxDoc,
  provider: OpenAbProvider,
  purpose: 'transport' | 'control',
  unseal: typeof storedAuthKey,
): TeamRuntimeEndpoint {
  const transportKey = unseal(doc.authKeyEnvelope)

  if (!transportKey) {
    throw new AppError(
      500,
      'sandbox_credential_unavailable',
      'Could not decrypt sandbox transport credential',
    )
  }
  const authKey = purpose === 'control' ? deriveRuntimeControlKey(transportKey) : transportKey

  return {
    url: doc.internalUrl,
    authKey,
    runtimeId: userSandboxRuntimeId(doc.teamId, doc.userId, provider),
    ...(provider === 'claude-code' ? {} : { provider }),
  }
}

async function provisionOrWakeSandbox(
  teamId: string,
  userId: string,
  deps: SandboxOrchestratorDeps,
): Promise<UserSandboxDoc> {
  const docker = getDockerClient(deps)
  const image = deps.config.image

  if (!image) {
    throw new AppError(503, 'user_sandbox_unavailable', 'User sandbox image is not configured')
  }
  assertSafeSandboxNetwork(deps.config.network)

  const now = (deps.now ?? (() => new Date()))()
  const seal = deps.sealAuthKey ?? sealRuntimeAuthKey
  const unseal = deps.unsealAuthKey ?? storedAuthKey
  const probe = deps.probeHealth ?? defaultProbeHealth
  const existing = await deps.store.findByOwner(teamId, userId)

  const containerName = existing?.containerName ?? userSandboxContainerName(teamId, userId)
  const volumeName = existing?.volumeName ?? userSandboxVolumeName(teamId, userId)
  const sandboxId = existing?.sandboxId ?? randomUUID()
  let authKey = existing ? unseal(existing.authKeyEnvelope) : null
  let authKeyEnvelope = existing?.authKeyEnvelope

  if (!authKey || !authKeyEnvelope || existing?.status === 'deprovisioned') {
    authKey = randomBytes(32).toString('hex')
    authKeyEnvelope = seal(authKey)
  }

  let doc: UserSandboxDoc = {
    sandboxId,
    teamId,
    userId,
    containerName,
    ...(existing?.containerId ? { containerId: existing.containerId } : {}),
    volumeName,
    image,
    networkName: deps.config.network,
    internalUrl: userSandboxInternalUrl(containerName),
    healthUrl: userSandboxHealthUrl(containerName),
    authKeyEnvelope,
    status: 'provisioning',
    quotas: deps.config.quotas,
    lastActiveAt: now,
    pausedAt: null,
    deprovisionedAt: null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }

  await docker.ensureVolume(
    volumeName,
    {
      'ngertiin.managed': 'true',
      'ngertiin.kind': 'user-sandbox-volume',
      'ngertiin.team_id': teamId,
      'ngertiin.user_id': userId,
      'ngertiin.sandbox_id': sandboxId,
    },
    deps.config.quotas.diskMb,
  )

  const inspected = await docker.inspectContainer(containerName)

  if (!inspected) {
    const created = await docker.createContainer({
      sandboxId,
      teamId,
      userId,
      containerName,
      volumeName,
      image,
      networkName: deps.config.network,
      authKey,
      backendUrl: deps.config.backendUrl,
      quotas: deps.config.quotas,
    })

    doc.containerId = created.id
    await deps.store.upsertSandbox(doc)
    await docker.startContainer(created.id)
    logEvent('info', 'agent.user_sandbox.provisioned', {
      team_id: teamId,
      user_id: userId,
      sandbox_id: sandboxId,
      container_name: containerName,
    })
  } else {
    doc.containerId = inspected.id
    if (!inspected.running) {
      await deps.store.upsertSandbox(doc)
      await docker.startContainer(inspected.id)
      logEvent('info', 'agent.user_sandbox.woken', {
        team_id: teamId,
        user_id: userId,
        sandbox_id: sandboxId,
        container_name: containerName,
      })
    }
  }

  await waitForSandboxHealthy(
    doc.healthUrl,
    probe,
    deps.wakeTimeoutMs ?? SANDBOX_WAKE_TIMEOUT_MS,
    deps.wakePollMs ?? SANDBOX_WAKE_POLL_MS,
  )

  const readyAt = (deps.now ?? (() => new Date()))()

  doc = {
    ...doc,
    status: 'running',
    lastActiveAt: readyAt,
    pausedAt: null,
    deprovisionedAt: null,
    updatedAt: readyAt,
  }
  await deps.store.upsertSandbox(doc)

  return doc
}

/**
 * Ensures `(teamId, userId)`'s isolated VPS sandbox is provisioned and running,
 * waking it automatically if paused, and returns its scoped ACP endpoint.
 * Concurrent calls for the same `(teamId, userId)` coalesce on one wake attempt.
 */
export async function ensureUserSandboxRunning(
  teamId: string,
  userId: string,
  options: {
    provider?: OpenAbProvider
    purpose?: 'transport' | 'control'
    deps?: SandboxOrchestratorDeps
  } = {},
): Promise<{ doc: UserSandboxDoc; endpoint: TeamRuntimeEndpoint }> {
  const deps = options.deps ?? defaultSandboxOrchestratorDeps()
  const key = `${teamId}:${userId}`
  let wake = inflightWakes.get(key)

  if (!wake) {
    wake = provisionOrWakeSandbox(teamId, userId, deps).finally(() => {
      if (inflightWakes.get(key) === wake) inflightWakes.delete(key)
    })
    inflightWakes.set(key, wake)
  }
  const doc = await wake
  const endpoint = endpointForSandbox(
    doc,
    options.provider ?? 'codex',
    options.purpose ?? 'transport',
    deps.unsealAuthKey ?? storedAuthKey,
  )

  return { doc, endpoint }
}

/** Stops a user's VPS sandbox container while preserving their persistent volume. */
export async function pauseUserSandbox(
  teamId: string,
  userId: string,
  reason: 'idle' | 'manual',
  deps: SandboxOrchestratorDeps = defaultSandboxOrchestratorDeps(),
): Promise<UserSandboxDoc | null> {
  const existing = await deps.store.findByOwner(teamId, userId)

  if (!existing || existing.status === 'deprovisioned') return null
  const docker = getDockerClient(deps)

  await docker.stopContainer(existing.containerId ?? existing.containerName, 10)
  const pausedAt = (deps.now ?? (() => new Date()))()
  const updated = await deps.store.updateStatus(teamId, userId, {
    status: 'paused',
    pausedAt,
  })

  logEvent('info', 'agent.user_sandbox.paused', {
    team_id: teamId,
    user_id: userId,
    sandbox_id: existing.sandboxId,
    container_name: existing.containerName,
    reason,
  })

  return updated
}

/**
 * Immediately halts and removes a departing member's VPS sandbox container and
 * queues their persistent volume for retention/cleanup per org policy.
 */
export async function deprovisionUserSandboxOnOffboard(
  teamId: string,
  userId: string,
  reason: 'team_removal' | 'team_leave' | 'manual',
  deps: SandboxOrchestratorDeps = defaultSandboxOrchestratorDeps(),
): Promise<UserSandboxDoc | null> {
  const existing = await deps.store.findByOwner(teamId, userId)

  if (!existing) return null
  const now = (deps.now ?? (() => new Date()))()
  const retentionMs = deps.config.offboardRetentionDays * 24 * 60 * 60 * 1000
  const retainUntil = new Date(now.getTime() + retentionMs)
  let volumeCleaned = false

  if (deps.docker || isUserSandboxConfigured(deps.config)) {
    const docker = getDockerClient(deps)

    await docker.stopContainer(existing.containerId ?? existing.containerName, 5).catch(() => undefined)
    await docker.removeContainer(existing.containerId ?? existing.containerName, true).catch(() => undefined)
    if (retentionMs === 0) {
      await docker.removeVolume(existing.volumeName).catch(() => undefined)
      volumeCleaned = true
    }
  }

  const updated = await deps.store.updateStatus(teamId, userId, {
    status: 'deprovisioned',
    pausedAt: null,
    deprovisionedAt: now,
    volumeCleanup: {
      status: volumeCleaned ? 'completed' : 'queued',
      reason,
      queuedAt: now,
      retainUntil,
      ...(volumeCleaned ? { completedAt: now } : {}),
    },
  })

  logEvent('info', 'agent.user_sandbox.deprovisioned', {
    team_id: teamId,
    user_id: userId,
    sandbox_id: existing.sandboxId,
    container_name: existing.containerName,
    reason,
    volume_cleanup: volumeCleaned ? 'completed' : 'queued',
    retain_until: retainUntil.toISOString(),
  })

  return updated
}

/**
 * Periodic sweep:
 * 1. Auto-pauses running user sandboxes that have been idle longer than `idlePauseMs`
 *    (preserving their persistent volume).
 * 2. Deletes offboarded sandbox volumes whose retention window has elapsed.
 */
export async function sweepUserSandboxes(
  deps: SandboxOrchestratorDeps = defaultSandboxOrchestratorDeps(),
): Promise<{ paused: number; cleanedVolumes: number }> {
  if (!deps.docker && !isUserSandboxConfigured(deps.config)) {
    return { paused: 0, cleanedVolumes: 0 }
  }

  const now = (deps.now ?? (() => new Date()))()
  const idleCutoff = new Date(now.getTime() - deps.config.idlePauseMs)
  const isBusy = deps.isBusy ?? (async () => false)
  let paused = 0
  let cleanedVolumes = 0

  const idleCandidates = await deps.store.listIdleRunning(idleCutoff)

  for (const sandbox of idleCandidates) {
    if (await isBusy(sandbox.teamId, sandbox.userId)) continue
    try {
      await pauseUserSandbox(sandbox.teamId, sandbox.userId, 'idle', deps)
      paused++
    } catch (error) {
      logError('agent.user_sandbox.idle_pause_failed', error, {
        team_id: sandbox.teamId,
        user_id: sandbox.userId,
        sandbox_id: sandbox.sandboxId,
      })
    }
  }

  const docker = getDockerClient(deps)
  const dueCleanups = await deps.store.listDueVolumeCleanups(now)

  for (const sandbox of dueCleanups) {
    try {
      await docker.removeVolume(sandbox.volumeName)
      await deps.store.updateStatus(sandbox.teamId, sandbox.userId, {
        volumeCleanup: {
          ...(sandbox.volumeCleanup ?? {
            reason: 'team_removal' as const,
            queuedAt: now,
            retainUntil: now,
          }),
          status: 'completed',
          completedAt: now,
        },
      })
      cleanedVolumes++
      logEvent('info', 'agent.user_sandbox.volume_cleaned', {
        team_id: sandbox.teamId,
        user_id: sandbox.userId,
        sandbox_id: sandbox.sandboxId,
        volume_name: sandbox.volumeName,
      })
    } catch (error) {
      logError('agent.user_sandbox.volume_cleanup_failed', error, {
        team_id: sandbox.teamId,
        user_id: sandbox.userId,
        sandbox_id: sandbox.sandboxId,
      })
    }
  }

  return { paused, cleanedVolumes }
}

export async function probeUserSandboxOrchestrator(
  deps: SandboxOrchestratorDeps = defaultSandboxOrchestratorDeps(),
): Promise<boolean> {
  if (!deps.docker && !isUserSandboxConfigured(deps.config)) return false

  return getDockerClient(deps).ping()
}

export function startUserSandboxSweep(): () => void {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await sweepUserSandboxes()
    } catch (error) {
      logError('agent.user_sandbox.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void tick(), SANDBOX_SWEEP_INTERVAL_MS)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}

export function touchUserSandboxActivity(teamId: string, userId: string): Promise<void> {
  return defaultUserSandboxStore.touchActivity(teamId, userId)
}
