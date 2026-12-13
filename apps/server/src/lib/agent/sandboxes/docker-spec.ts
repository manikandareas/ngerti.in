import { AppError } from '@/lib/errors'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'

const FORBIDDEN_SANDBOX_NETWORKS = new Set(['data', 'host', 'sandbox-control'])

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
  quotas: { cpus: number; memoryMb: number; pidsLimit: number }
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
    throw new AppError(
      500,
      'invalid_docker_proxy_url',
      'NGERTIIN_DOCKER_PROXY_URL is not a valid URL',
    )
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError(
      500,
      'invalid_docker_proxy_url',
      'NGERTIIN_DOCKER_PROXY_URL must use http(s) to reach the scoped socket proxy',
    )
  }

  return stripTrailingSlashes(proxyUrl)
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
