import { AppError } from '@/lib/errors'

import type { UserSandboxQuotas } from './types'

const FORBIDDEN_SANDBOX_NETWORKS = new Set(['data', 'host', 'sandbox-control'])

export type SandboxContainerSpec = {
  sandboxId: string
  teamId: string
  userId: string
  containerName: string
  volumeName: string
  image: string
  networkName: string
  authKey: string
  backendUrl: string
  quotas: UserSandboxQuotas
}

export type DockerContainerInspect = {
  id: string
  name: string
  running: boolean
  status: string
  /** The image reference it was created from. */
  image?: string
}

/** A member's cloud computer: the agent host joined as their device, its home on one volume. */
export type CloudComputerSpec = {
  containerName: string
  volumeName: string
  image: string
  networkName: string
  /** Where the host dials Ngertiin. */
  apiUrl: string
  /** Used once; the credential the host saves on the volume wins on every later start. */
  joinToken: string
  /** Hostnames that resolve to the Docker host, so the deployment's public URLs work inside. */
  hostGatewayNames: string[]
  labels: Record<string, string>
  quotas: Omit<UserSandboxQuotas, 'diskMb'>
}

export type DockerContainerSummary = {
  id: string
  running: boolean
  labels: Record<string, string>
}

export type DockerProxyClient = {
  ping: () => Promise<boolean>
  ensureVolume: (name: string, labels: Record<string, string>, diskMb?: number) => Promise<void>
  removeVolume: (name: string) => Promise<void>
  inspectContainer: (nameOrId: string) => Promise<DockerContainerInspect | null>
  createContainer: (spec: SandboxContainerSpec) => Promise<{ id: string }>
  createCloudComputer: (spec: CloudComputerSpec) => Promise<{ id: string }>
  /** Containers, running or not, carrying this label (`key=value`). */
  listContainers: (label: string) => Promise<DockerContainerSummary[]>
  ensureNetwork: (name: string, labels: Record<string, string>) => Promise<void>
  startContainer: (idOrName: string) => Promise<void>
  stopContainer: (idOrName: string, timeoutSeconds?: number) => Promise<void>
  removeContainer: (idOrName: string, force?: boolean) => Promise<void>
}

export type DockerFetch = (input: string, init?: RequestInit) => Promise<Response>

/** Validates that a sandbox network never attaches to MongoDB/Redis (`data`), host, or Docker control networks. */
export function assertSafeSandboxNetwork(networkName: string): void {
  const normalized = networkName.trim().toLowerCase()

  if (
    !normalized ||
    FORBIDDEN_SANDBOX_NETWORKS.has(normalized) ||
    normalized.endsWith('_data') ||
    normalized.endsWith('_sandbox-control')
  ) {
    throw new AppError(
      500,
      'unsafe_sandbox_network',
      `Sandbox network "${networkName}" is forbidden; sandboxes must never join data, host, or sandbox-control networks`,
    )
  }
}

export function assertSafeDockerProxyUrl(proxyUrl: string): string {
  let parsed: URL

  try {
    parsed = new URL(proxyUrl)
  } catch {
    throw new AppError(500, 'invalid_docker_proxy_url', 'NGERTIIN_DOCKER_PROXY_URL is not a valid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError(
      500,
      'invalid_docker_proxy_url',
      'NGERTIIN_DOCKER_PROXY_URL must use http(s) to reach the scoped socket proxy',
    )
  }

  return proxyUrl.replace(/\/+$/u, '')
}

/**
 * Builds the hardened Docker Engine API `/containers/create` request payload for a
 * single-user isolated VPS sandbox:
 * - Non-root UID/GID (`1000:1000`), separate namespaces, `CapDrop: ['ALL']`,
 *   `no-new-privileges:true`, `ReadonlyRootfs: true`, `Privileged: false`.
 * - Single dedicated persistent volume mounted at `/var/lib/ngertiin/sandbox`
 *   (no bind mounts, no Docker socket, no cross-user volumes).
 * - Strict CPU, memory (with swap capped), and PID limits.
 */
export function buildSandboxContainerCreateBody(spec: SandboxContainerSpec): Record<string, unknown> {
  assertSafeSandboxNetwork(spec.networkName)

  const memoryBytes = Math.round(spec.quotas.memoryMb * 1024 * 1024)
  const nanoCpus = Math.round(spec.quotas.cpus * 1_000_000_000)

  return {
    Image: spec.image,
    User: '1000:1000',
    Hostname: spec.containerName,
    Env: [
      'OPENAB_ACP_ENABLED=true',
      'OPENAB_STREAM_EDIT_INTERVAL_MS=300',
      `OPENAB_ACP_AUTH_KEY=${spec.authKey}`,
      'NGERTIIN_RUNTIME_PROFILE=user-sandbox',
      `NGERTIIN_BACKEND_URL=${spec.backendUrl}`,
      'HOME=/var/lib/ngertiin/sandbox/home',
      'NGERTIIN_PROVIDERS_DIR=/var/lib/ngertiin/sandbox/providers',
      'NGERTIIN_RUNTIME_WORKSPACE=/var/lib/ngertiin/sandbox/workspace',
      'PLAYWRIGHT_BROWSERS_PATH=/home/node/.cache/ms-playwright',
    ],
    Labels: {
      'ngertiin.managed': 'true',
      'ngertiin.kind': 'user-sandbox',
      'ngertiin.sandbox_id': spec.sandboxId,
      'ngertiin.team_id': spec.teamId,
      'ngertiin.user_id': spec.userId,
    },
    HostConfig: {
      Init: true,
      Privileged: false,
      ReadonlyRootfs: true,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      NetworkMode: spec.networkName,
      NanoCpus: nanoCpus,
      Memory: memoryBytes,
      MemorySwap: memoryBytes,
      PidsLimit: spec.quotas.pidsLimit,
      Binds: [],
      Mounts: [
        {
          Type: 'volume',
          Source: spec.volumeName,
          Target: '/var/lib/ngertiin/sandbox',
          ReadOnly: false,
        },
      ],
      Tmpfs: {
        '/tmp': 'rw,nosuid,nodev,size=512m',
        '/run': 'rw,nosuid,nodev,size=64m',
      },
      RestartPolicy: { Name: 'no' },
    },
    NetworkingConfig: {
      EndpointsConfig: {
        [spec.networkName]: {
          Aliases: [spec.containerName],
        },
      },
    },
  }
}

/**
 * The `/containers/create` body of a cloud computer. Hardened like a sandbox (uid 1000,
 * no capabilities, no new privileges, CPU/memory/PID limits, one volume, no binds), but
 * with a writable root: agents install tools and update themselves where a Mac would.
 * The image's entrypoint runs the agent host when NGERTIIN_JOIN_TOKEN is set.
 */
export function buildCloudComputerCreateBody(spec: CloudComputerSpec): Record<string, unknown> {
  assertSafeSandboxNetwork(spec.networkName)
  const memoryBytes = Math.round(spec.quotas.memoryMb * 1024 * 1024)

  return {
    Image: spec.image,
    User: '1000:1000',
    Hostname: spec.containerName,
    Env: [`NGERTIIN_JOIN_TOKEN=${spec.joinToken}`, `NGERTIIN_API_URL=${spec.apiUrl}`],
    Labels: spec.labels,
    HostConfig: {
      Init: true,
      Privileged: false,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      NetworkMode: spec.networkName,
      ExtraHosts: spec.hostGatewayNames.map((name) => `${name}:host-gateway`),
      NanoCpus: Math.round(spec.quotas.cpus * 1_000_000_000),
      Memory: memoryBytes,
      MemorySwap: memoryBytes,
      PidsLimit: spec.quotas.pidsLimit,
      Binds: [],
      Mounts: [{ Type: 'volume', Source: spec.volumeName, Target: '/home/node', ReadOnly: false }],
      Tmpfs: { '/tmp': 'rw,nosuid,nodev,size=1g' },
      // Ngertiin starts it on demand; a host reboot leaves it stopped until it is needed.
      RestartPolicy: { Name: 'no' },
    },
  }
}

export function createDockerProxyClient(
  rawProxyUrl: string,
  fetchFn: DockerFetch = (input, init) => fetch(input, init),
): DockerProxyClient {
  const baseUrl = assertSafeDockerProxyUrl(rawProxyUrl)

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)

    try {
      return await fetchFn(`${baseUrl}${path}`, {
        ...init,
        signal: init.signal ?? controller.signal,
      })
    } catch (error) {
      throw new AppError(
        503,
        'sandbox_orchestrator_unavailable',
        `Docker sandbox orchestrator proxy is unreachable: ${error instanceof Error ? error.message : String(error)}`,
      )
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async ping() {
      try {
        const res = await request('/_ping', { method: 'GET' })

        return res.ok
      } catch {
        return false
      }
    },

    async ensureVolume(name, labels, diskMb) {
      const inspect = await request(`/volumes/${encodeURIComponent(name)}`, { method: 'GET' })

      if (inspect.ok) return
      if (inspect.status !== 404) {
        throw new AppError(
          502,
          'sandbox_volume_error',
          `Could not inspect sandbox volume ${name} (HTTP ${inspect.status})`,
        )
      }
      const res = await request('/volumes/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          Name: name,
          Labels: {
            ...labels,
            ...(diskMb ? { 'ngertiin.disk_quota_mb': String(diskMb) } : {}),
          },
        }),
      })

      if (!res.ok) {
        const text = await res.text().catch(() => '')

        throw new AppError(
          502,
          'sandbox_volume_error',
          `Could not create sandbox volume ${name} (HTTP ${res.status}): ${text.slice(0, 200)}`,
        )
      }
    },

    async removeVolume(name) {
      const res = await request(`/volumes/${encodeURIComponent(name)}?force=true`, {
        method: 'DELETE',
      })

      if (res.ok || res.status === 404) return
      const text = await res.text().catch(() => '')

      throw new AppError(
        502,
        'sandbox_volume_error',
        `Could not remove sandbox volume ${name} (HTTP ${res.status}): ${text.slice(0, 200)}`,
      )
    },

    async inspectContainer(nameOrId) {
      const res = await request(`/containers/${encodeURIComponent(nameOrId)}/json`, {
        method: 'GET',
      })

      if (res.status === 404) return null
      if (!res.ok) {
        throw new AppError(
          502,
          'sandbox_container_error',
          `Could not inspect sandbox container ${nameOrId} (HTTP ${res.status})`,
        )
      }
      const data = (await res.json()) as {
        Id?: string
        Name?: string
        State?: { Running?: boolean; Status?: string }
        Config?: { Image?: string }
      }

      return {
        id: data.Id ?? nameOrId,
        name: (data.Name ?? nameOrId).replace(/^\/+/u, ''),
        running: Boolean(data.State?.Running),
        status: data.State?.Status ?? 'unknown',
        ...(data.Config?.Image ? { image: data.Config.Image } : {}),
      }
    },

    async listContainers(label) {
      const filters = encodeURIComponent(JSON.stringify({ label: [label] }))
      const res = await request(`/containers/json?all=true&filters=${filters}`, { method: 'GET' })

      if (!res.ok)
        throw new AppError(502, 'sandbox_container_error', `Could not list containers (HTTP ${res.status})`)
      const rows = (await res.json()) as { Id: string; State?: string; Labels?: Record<string, string> }[]

      return rows.map((row) => ({ id: row.Id, running: row.State === 'running', labels: row.Labels ?? {} }))
    },

    async ensureNetwork(name, labels) {
      if ((await request(`/networks/${encodeURIComponent(name)}`, { method: 'GET' })).ok) return
      const res = await request('/networks/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ Name: name, Driver: 'bridge', CheckDuplicate: true, Labels: labels }),
      })

      // 409: another replica created it meanwhile.
      if (res.ok || res.status === 409) return
      const text = await res.text().catch(() => '')

      throw new AppError(502, 'sandbox_network_error', `Could not create network ${name} (HTTP ${res.status}): ${text.slice(0, 200)}`)
    },

    async createCloudComputer(spec) {
      const create = () =>
        request(`/containers/create?name=${encodeURIComponent(spec.containerName)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(buildCloudComputerCreateBody(spec)),
        })
      let res = await create()

      // An image the host does not have yet is pulled once (public registries only: no auth).
      if (res.status === 404) {
        const pull = await fetchFn(`${baseUrl}/images/create?fromImage=${encodeURIComponent(spec.image)}`, {
          method: 'POST',
          signal: AbortSignal.timeout(10 * 60_000),
        }).catch(() => null)

        // The pull streams its progress; reading it to the end waits for the pull.
        if (pull?.ok) {
          await pull.text()
          res = await create()
        }
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '')

        throw new AppError(
          502,
          'sandbox_container_error',
          `Could not create cloud computer ${spec.containerName} (HTTP ${res.status}): ${text.slice(0, 240)}`,
        )
      }
      const data = (await res.json()) as { Id?: string }

      if (!data.Id) throw new AppError(502, 'sandbox_container_error', 'Docker proxy did not return a container ID')

      return { id: data.Id }
    },

    async createContainer(spec) {
      const body = buildSandboxContainerCreateBody(spec)
      const res = await request(
        `/containers/create?name=${encodeURIComponent(spec.containerName)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      )

      if (!res.ok) {
        const text = await res.text().catch(() => '')

        throw new AppError(
          502,
          'sandbox_container_error',
          `Could not create sandbox container ${spec.containerName} (HTTP ${res.status}): ${text.slice(0, 240)}`,
        )
      }
      const data = (await res.json()) as { Id?: string }

      if (!data.Id) {
        throw new AppError(502, 'sandbox_container_error', 'Docker proxy did not return a container ID')
      }

      return { id: data.Id }
    },

    async startContainer(idOrName) {
      const res = await request(`/containers/${encodeURIComponent(idOrName)}/start`, {
        method: 'POST',
      })

      // 304 = already started.
      if (res.ok || res.status === 304) return
      const text = await res.text().catch(() => '')

      throw new AppError(
        502,
        'sandbox_container_error',
        `Could not start sandbox container ${idOrName} (HTTP ${res.status}): ${text.slice(0, 200)}`,
      )
    },

    async stopContainer(idOrName, timeoutSeconds = 10) {
      const res = await request(
        `/containers/${encodeURIComponent(idOrName)}/stop?t=${timeoutSeconds}`,
        { method: 'POST' },
      )

      // 304 = already stopped, 404 = already removed.
      if (res.ok || res.status === 304 || res.status === 404) return
      const text = await res.text().catch(() => '')

      throw new AppError(
        502,
        'sandbox_container_error',
        `Could not stop sandbox container ${idOrName} (HTTP ${res.status}): ${text.slice(0, 200)}`,
      )
    },

    async removeContainer(idOrName, force = true) {
      const res = await request(
        `/containers/${encodeURIComponent(idOrName)}?force=${force ? 'true' : 'false'}&v=false`,
        { method: 'DELETE' },
      )

      if (res.ok || res.status === 404) return
      const text = await res.text().catch(() => '')

      throw new AppError(
        502,
        'sandbox_container_error',
        `Could not remove sandbox container ${idOrName} (HTTP ${res.status}): ${text.slice(0, 200)}`,
      )
    },
  }
}
