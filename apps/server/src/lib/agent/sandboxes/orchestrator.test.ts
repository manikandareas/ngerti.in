import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import {
  assertSafeSandboxNetwork,
  buildSandboxContainerCreateBody,
  deprovisionUserSandboxOnOffboard,
  ensureUserSandboxRunning,
  sweepUserSandboxes,
  userSandboxContainerName,
  userSandboxVolumeName,
} from './index'
import { createUserSandboxRoutes } from '@/routes/agent/routes-sandboxes'

import type { DockerProxyClient, SandboxContainerSpec } from './docker-client'
import type { SandboxOrchestratorDeps } from './orchestrator'
import type { UserSandboxStore } from './store'
import type { UserSandboxDoc } from './types'
import type { TeamAuthVariables } from '@/middleware/auth'

const TEAM_ID = '69e989027ab63e8d6a0ffcb6'

function createFakeDockerAndStore(initialNow = new Date('2026-12-07T12:00:00Z')) {
  let currentNow = initialNow
  const docs = new Map<string, UserSandboxDoc>()
  const volumes = new Map<string, { name: string; labels: Record<string, string>; diskMb?: number }>()
  const containers = new Map<
    string,
    { id: string; spec: SandboxContainerSpec; running: boolean; startCount: number; stopCount: number }
  >()

  const store: UserSandboxStore = {
    async findByOwner(teamId, userId) {
      return docs.get(`${teamId}:${userId}`) ?? null
    },
    async upsertSandbox(doc) {
      docs.set(`${doc.teamId}:${doc.userId}`, { ...doc })

      return doc
    },
    async updateStatus(teamId, userId, patch) {
      const existing = docs.get(`${teamId}:${userId}`)

      if (!existing) return null
      const next: UserSandboxDoc = {
        ...existing,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.containerId !== undefined ? { containerId: patch.containerId } : {}),
        ...(patch.lastActiveAt !== undefined ? { lastActiveAt: patch.lastActiveAt } : {}),
        ...(patch.pausedAt !== undefined ? { pausedAt: patch.pausedAt } : {}),
        ...(patch.deprovisionedAt !== undefined ? { deprovisionedAt: patch.deprovisionedAt } : {}),
        ...(patch.volumeCleanup !== undefined
          ? { volumeCleanup: patch.volumeCleanup ?? undefined }
          : {}),
        updatedAt: currentNow,
      }

      docs.set(`${teamId}:${userId}`, next)

      return next
    },
    async touchActivity(teamId, userId, at = currentNow) {
      const existing = docs.get(`${teamId}:${userId}`)

      if (existing && existing.status !== 'deprovisioned') {
        docs.set(`${teamId}:${userId}`, { ...existing, lastActiveAt: at, updatedAt: at })
      }
    },
    async listIdleRunning(olderThan) {
      return [...docs.values()].filter(
        (doc) => doc.status === 'running' && doc.lastActiveAt.getTime() <= olderThan.getTime(),
      )
    },
    async listDueVolumeCleanups(now) {
      return [...docs.values()].filter(
        (doc) =>
          doc.volumeCleanup?.status === 'queued' &&
          doc.volumeCleanup.retainUntil.getTime() <= now.getTime(),
      )
    },
  }

  const docker: DockerProxyClient = {
    async ping() {
      return true
    },
    async ensureVolume(name, labels, diskMb) {
      if (!volumes.has(name)) volumes.set(name, { name, labels, diskMb })
    },
    async removeVolume(name) {
      volumes.delete(name)
    },
    async inspectContainer(nameOrId) {
      const found =
        containers.get(nameOrId) ??
        [...containers.values()].find((entry) => entry.id === nameOrId)

      if (!found) return null

      return {
        id: found.id,
        name: found.spec.containerName,
        running: found.running,
        status: found.running ? 'running' : 'exited',
      }
    },
    async createContainer(spec) {
      const id = `cid-${spec.containerName}`

      containers.set(spec.containerName, {
        id,
        spec,
        running: false,
        startCount: 0,
        stopCount: 0,
      })

      return { id }
    },
    createCloudComputer: async () => Promise.reject(new Error('not used by sandboxes')),
    listContainers: async () => [],
    ensureNetwork: async () => {},
    async startContainer(idOrName) {
      const found =
        containers.get(idOrName) ??
        [...containers.values()].find((entry) => entry.id === idOrName)

      if (!found) throw new Error(`missing container ${idOrName}`)
      found.running = true
      found.startCount++
    },
    async stopContainer(idOrName) {
      const found =
        containers.get(idOrName) ??
        [...containers.values()].find((entry) => entry.id === idOrName)

      if (!found) return
      found.running = false
      found.stopCount++
    },
    async removeContainer(idOrName) {
      for (const [name, entry] of containers.entries()) {
        if (name === idOrName || entry.id === idOrName) {
          containers.delete(name)
        }
      }
    },
  }

  const deps: SandboxOrchestratorDeps = {
    config: {
      dockerProxyUrl: 'http://docker-socket-proxy:2375',
      image: 'ghcr.io/manikandareas/ngerti.in/runtime-codex@sha256:abc123',
      network: 'ngertiin-prod_sandbox-net',
      backendUrl: 'http://backend:3000',
      quotas: { cpus: 1.5, memoryMb: 2048, pidsLimit: 256, diskMb: 10240 },
      idlePauseMs: 30 * 60_000,
      offboardRetentionDays: 7,
    },
    store,
    docker,
    probeHealth: async () => true,
    sealAuthKey: (raw) => ({
      v: 1,
      alg: 'A256GCM',
      keyId: 'test',
      iv: '00',
      authTag: '00',
      ciphertext: raw,
    }),
    unsealAuthKey: (env) => env?.ciphertext ?? null,
    now: () => currentNow,
    wakePollMs: 5,
    wakeTimeoutMs: 500,
  }

  return {
    deps,
    docs,
    volumes,
    containers,
    advanceMs: (ms: number) => {
      currentNow = new Date(currentNow.getTime() + ms)
    },
  }
}

describe('per-user VPS sandbox orchestrator (P3.1)', () => {
  test('builds hardened non-root container payload and blocks data/host/sandbox-control networks', () => {
    for (const forbidden of ['data', 'ngertiin-prod_data', 'host', 'sandbox-control', 'ngertiin-prod_sandbox-control']) {
      expect(() => assertSafeSandboxNetwork(forbidden)).toThrow(/forbidden/i)
    }

    const body = buildSandboxContainerCreateBody({
      sandboxId: 'sbx-1',
      teamId: TEAM_ID,
      userId: 'user-a',
      containerName: userSandboxContainerName(TEAM_ID, 'user-a'),
      volumeName: userSandboxVolumeName(TEAM_ID, 'user-a'),
      image: 'ghcr.io/manikandareas/ngerti.in/runtime-codex@sha256:abc123',
      networkName: 'ngertiin-prod_sandbox-net',
      authKey: 'a'.repeat(64),
      backendUrl: 'http://backend:3000',
      quotas: { cpus: 1.5, memoryMb: 2048, pidsLimit: 256, diskMb: 10240 },
    })
    const hostConfig = body.HostConfig as Record<string, unknown>

    expect(body.User).toBe('1000:1000')
    expect(hostConfig.CapDrop).toEqual(['ALL'])
    expect(hostConfig.ReadonlyRootfs).toBe(true)
    expect(hostConfig.Privileged).toBe(false)
    expect(hostConfig.SecurityOpt).toEqual(['no-new-privileges:true'])
    expect(hostConfig.Binds).toEqual([])
    expect(hostConfig.PidsLimit).toBe(256)
    expect(hostConfig.Memory).toBe(2048 * 1024 * 1024)
    expect(hostConfig.MemorySwap).toBe(2048 * 1024 * 1024)
    expect(hostConfig.NanoCpus).toBe(1_500_000_000)
    expect(hostConfig.NetworkMode).toBe('ngertiin-prod_sandbox-net')
    expect(hostConfig.Mounts).toEqual([
      {
        Type: 'volume',
        Source: userSandboxVolumeName(TEAM_ID, 'user-a'),
        Target: '/var/lib/ngertiin/sandbox',
        ReadOnly: false,
      },
    ])
  })

  test('provisions strictly isolated containers, volumes, and auth keys for User A and User B simultaneously', async () => {
    const harness = createFakeDockerAndStore()

    const [a, b] = await Promise.all([
      ensureUserSandboxRunning(TEAM_ID, 'user-a', { provider: 'codex', deps: harness.deps }),
      ensureUserSandboxRunning(TEAM_ID, 'user-b', { provider: 'codex', deps: harness.deps }),
    ])

    expect(a.doc.containerName).not.toBe(b.doc.containerName)
    expect(a.doc.volumeName).not.toBe(b.doc.volumeName)
    expect(a.endpoint.url).not.toBe(b.endpoint.url)
    expect(a.endpoint.authKey).not.toBe(b.endpoint.authKey)
    expect(harness.volumes.size).toBe(2)
    expect(harness.containers.size).toBe(2)
    expect(harness.containers.get(a.doc.containerName)?.spec.volumeName).toBe(a.doc.volumeName)
    expect(harness.containers.get(b.doc.containerName)?.spec.volumeName).toBe(b.doc.volumeName)
  })

  test('idle auto-pauses sandbox preserving volume, wakes automatically on demand, and re-pauses after idle', async () => {
    const harness = createFakeDockerAndStore()

    const first = await ensureUserSandboxRunning(TEAM_ID, 'user-a', {
      provider: 'codex',
      deps: harness.deps,
    })

    expect(first.doc.status).toBe('running')
    expect(harness.containers.get(first.doc.containerName)?.startCount).toBe(1)

    // Still active before idle timeout.
    harness.advanceMs(15 * 60_000)
    expect((await sweepUserSandboxes(harness.deps)).paused).toBe(0)

    // Past 30m idle threshold -> container stops, volume preserved.
    harness.advanceMs(20 * 60_000)
    const paused = await sweepUserSandboxes(harness.deps)

    expect(paused.paused).toBe(1)
    expect(harness.docs.get(`${TEAM_ID}:user-a`)?.status).toBe('paused')
    expect(harness.containers.get(first.doc.containerName)?.running).toBe(false)
    expect(harness.volumes.has(first.doc.volumeName)).toBe(true)

    // Scheduled Personal Routine or Task wakes the paused container without losing the volume.
    const woken = await ensureUserSandboxRunning(TEAM_ID, 'user-a', {
      provider: 'codex',
      deps: harness.deps,
    })

    expect(woken.doc.status).toBe('running')
    expect(woken.doc.volumeName).toBe(first.doc.volumeName)
    expect(harness.containers.get(first.doc.containerName)?.startCount).toBe(2)

    // Re-pauses again after idle timeout.
    harness.advanceMs(35 * 60_000)
    expect((await sweepUserSandboxes(harness.deps)).paused).toBe(1)
    expect(harness.docs.get(`${TEAM_ID}:user-a`)?.status).toBe('paused')
  })

  test('offboarding halts container immediately and deletes volume once retention window elapses', async () => {
    const harness = createFakeDockerAndStore()
    const started = await ensureUserSandboxRunning(TEAM_ID, 'user-a', { deps: harness.deps })

    const deprovisioned = await deprovisionUserSandboxOnOffboard(
      TEAM_ID,
      'user-a',
      'team_removal',
      harness.deps,
    )

    expect(deprovisioned?.status).toBe('deprovisioned')
    expect(deprovisioned?.volumeCleanup?.status).toBe('queued')
    expect(harness.containers.has(started.doc.containerName)).toBe(false)
    // Volume retained during org policy window.
    expect(harness.volumes.has(started.doc.volumeName)).toBe(true)

    // Before retention expiry -> still retained.
    harness.advanceMs(3 * 24 * 60 * 60_000)
    expect((await sweepUserSandboxes(harness.deps)).cleanedVolumes).toBe(0)
    expect(harness.volumes.has(started.doc.volumeName)).toBe(true)

    // After 7-day retention window -> volume cleaned automatically.
    harness.advanceMs(5 * 24 * 60 * 60_000)
    expect((await sweepUserSandboxes(harness.deps)).cleanedVolumes).toBe(1)
    expect(harness.volumes.has(started.doc.volumeName)).toBe(false)
    expect(harness.docs.get(`${TEAM_ID}:user-a`)?.volumeCleanup?.status).toBe('completed')
  })

  test('sandbox self-service routes strictly scope to the authenticated user', async () => {
    const harness = createFakeDockerAndStore()
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.use('/teams/:teamId/sandbox/*', async (c, next) => {
      c.set('teamId', c.req.param('teamId'))
      c.set('userId', c.req.header('x-user') ?? 'user-a')
      c.set('teamRole', (c.req.header('x-role') ?? 'EDITOR') as TeamAuthVariables['teamRole'])
      await next()
    })
    app.route('/teams/:teamId/sandbox', createUserSandboxRoutes(() => harness.deps))

    const wakeRes = await app.request(`/teams/${TEAM_ID}/sandbox/wake`, {
      method: 'POST',
      headers: { 'x-user': 'user-a' },
    })

    expect(wakeRes.status).toBe(200)
    const wakeBody = (await wakeRes.json()) as { enabled: boolean; sandbox: { userId: string; status: string } }

    expect(wakeBody.enabled).toBe(true)
    expect(wakeBody.sandbox.userId).toBe('user-a')
    expect(wakeBody.sandbox.status).toBe('running')

    // Admin inspecting /sandbox sees only their own (null), never User A's sandbox.
    const adminView = await app.request(`/teams/${TEAM_ID}/sandbox`, {
      headers: { 'x-user': 'admin-1', 'x-role': 'ADMINISTRATOR' },
    })
    const adminBody = (await adminView.json()) as { enabled: boolean; sandbox: unknown }

    expect(adminBody.enabled).toBe(true)
    expect(adminBody.sandbox).toBeNull()
  })
})
