import { config } from '@/config'
import { logError, logEvent } from '@/lib/observability'

import { createDockerProxyClient } from './docker-client'
import { defaultUserSandboxStore } from './store'

import type { DockerProxyClient } from './docker-client'
import type { UserSandboxStore } from './store'

const RETIRE_SWEEP_INTERVAL_MS = 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export type RetireSandboxDeps = {
  store: UserSandboxStore
  docker: DockerProxyClient
  retentionDays: number
  now?: () => Date
}

/**
 * Removes the per-user sandboxes of the retired subscription path: every container
 * at once, every volume (which may still hold a member's sign-in) once the
 * retention window has passed. Idempotent; a no-op once none remain.
 */
export async function retireLegacyUserSandboxes(
  deps: RetireSandboxDeps,
): Promise<{ removedContainers: number; removedVolumes: number }> {
  const now = (deps.now ?? (() => new Date()))()
  const retainUntil = new Date(now.getTime() + deps.retentionDays * DAY_MS)
  let removedContainers = 0
  let removedVolumes = 0

  for (const sandbox of await deps.store.listLive()) {
    const container = sandbox.containerId ?? sandbox.containerName

    try {
      await deps.docker.removeContainer(container, true)
      await deps.store.markRetired(sandbox.sandboxId, now, {
        status: 'queued',
        reason: 'retired',
        queuedAt: now,
        retainUntil,
      })
      removedContainers++
    } catch (error) {
      logError('agent.user_sandbox.retire_failed', error, { sandbox_id: sandbox.sandboxId })
    }
  }

  for (const sandbox of await deps.store.listDueVolumeCleanups(now)) {
    try {
      await deps.docker.removeVolume(sandbox.volumeName)
      await deps.store.completeVolumeCleanup(sandbox.sandboxId, now)
      removedVolumes++
    } catch (error) {
      logError('agent.user_sandbox.volume_cleanup_failed', error, { sandbox_id: sandbox.sandboxId })
    }
  }

  if (removedContainers || removedVolumes) {
    logEvent('info', 'agent.user_sandbox.retired', {
      removed_containers: removedContainers,
      removed_volumes: removedVolumes,
    })
  }

  return { removedContainers, removedVolumes }
}

/** Runs the retirement now and hourly until every old volume is gone. Inert without a Docker host. */
export function startLegacyUserSandboxRetirement(): () => void {
  const proxyUrl = config.userSandbox.dockerProxyUrl

  if (!proxyUrl) return () => {}
  const deps: RetireSandboxDeps = {
    store: defaultUserSandboxStore,
    docker: createDockerProxyClient(proxyUrl),
    retentionDays: config.userSandbox.offboardRetentionDays,
  }
  const tick = () =>
    void retireLegacyUserSandboxes(deps).catch((error: unknown) =>
      logError('agent.user_sandbox.retire_sweep_failed', error),
    )
  const timer = setInterval(tick, RETIRE_SWEEP_INTERVAL_MS)

  timer.unref()
  tick()

  return () => clearInterval(timer)
}
