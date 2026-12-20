import { AppError } from '@/lib/errors'

import { assertSafeDockerProxyUrl, buildCloudComputerCreateBody } from './docker-spec'
import type { DockerFetch, DockerProxyClient } from './docker-spec'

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
        throw new AppError(
          502,
          'sandbox_container_error',
          `Could not list containers (HTTP ${res.status})`,
        )
      const rows = (await res.json()) as {
        Id: string
        State?: string
        Labels?: Record<string, string>
      }[]

      return rows.map((row) => ({
        id: row.Id,
        running: row.State === 'running',
        labels: row.Labels ?? {},
      }))
    },

    async ensureNetwork(name, labels) {
      if ((await request(`/networks/${encodeURIComponent(name)}`, { method: 'GET' })).ok) return
      const res = await request('/networks/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          Name: name,
          Driver: 'bridge',
          Options: { 'com.docker.network.bridge.enable_icc': 'false' },
          CheckDuplicate: true,
          Labels: labels,
        }),
      })

      // 409: another replica created it meanwhile.
      if (res.ok || res.status === 409) return
      const text = await res.text().catch(() => '')

      throw new AppError(
        502,
        'sandbox_network_error',
        `Could not create network ${name} (HTTP ${res.status}): ${text.slice(0, 200)}`,
      )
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
        const pull = await fetchFn(
          `${baseUrl}/images/create?fromImage=${encodeURIComponent(spec.image)}`,
          {
            method: 'POST',
            signal: AbortSignal.timeout(10 * 60_000),
          },
        ).catch(() => null)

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

      if (!data.Id)
        throw new AppError(
          502,
          'sandbox_container_error',
          'Docker proxy did not return a container ID',
        )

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

export {
  assertSafeSandboxNetwork,
  assertSafeDockerProxyUrl,
  buildCloudComputerCreateBody,
} from './docker-spec'
export type {
  DockerContainerInspect,
  CloudComputerSpec,
  DockerContainerSummary,
  DockerProxyClient,
  DockerFetch,
} from './docker-spec'
