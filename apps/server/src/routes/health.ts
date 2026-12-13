import { Hono } from 'hono'

import { config } from '@/config'
import { createDockerProxyClient } from '@/lib/agent/sandboxes'
import { db } from '@/lib/db'
import { isShuttingDown } from '@/lib/lifecycle'
import { pingRedis, redisClientEnded, redisEnabled } from '@/lib/redis'

export const health = new Hono()

export type OrgRuntimeProbe = (url: string) => Promise<boolean>

async function defaultOrgRuntimeProbe(url: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2_500)

  try {
    const response = await fetch(url, { method: 'GET', signal: controller.signal })

    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

let orgRuntimeProbe: OrgRuntimeProbe = defaultOrgRuntimeProbe

/** Test hook to override the Org VPS Runtime HTTP readiness probe. */
export function setOrgRuntimeProbeForTest(probe: OrgRuntimeProbe | null): void {
  orgRuntimeProbe = probe ?? defaultOrgRuntimeProbe
}

// Liveness probe. A Redis client that reached `end` fails every later command
// while the pod still serves traffic, so restarting is the only recovery.
health.get('/', (c) => {
  if (redisClientEnded()) {
    return c.json({ status: 'redis_client_ended' }, 503)
  }

  return c.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  })
})

health.get('/db', async (c) => {
  const result = await db().command({ ping: 1 })

  return c.json({ status: 'ok', ping: result })
})

health.get('/redis', async (c) => {
  if (!redisEnabled()) {
    return c.json({ status: 'disabled' })
  }
  const ok = await pingRedis()

  return c.json({ status: ok ? 'ok' : 'unavailable' }, ok ? 200 : 503)
})

// Readiness probe: 200 only when this pod is ready to take traffic. K8s uses
// it to decide when to add us to the Service endpoints, and we flip it to 503
// on shutdown so the LB removes us BEFORE we stop accepting connections.
//
// Redis is intentionally NOT a readiness gate: it's a shared dependency, so a
// Sentinel failover or brief outage would flip every replica to 503 at once,
// deregistering the whole Service. The cross-replica paths degrade gracefully
// when Redis is down, and same-replica traffic keeps working. Use
// /health/redis to monitor Redis health independently.
health.get('/ready', async (c) => {
  if (isShuttingDown()) {
    return c.json({ status: 'shutting_down' }, 503)
  }
  try {
    const hello = await db().command({ hello: 1 })

    // Routines, shared work and live change streams require a transactional MongoDB deployment.
    if (!hello.setName && hello.msg !== 'isdbgrid') {
      return c.json({ status: 'db_replica_set_required' }, 503)
    }
    if (!hello.isWritablePrimary) return c.json({ status: 'db_unavailable' }, 503)
  } catch {
    return c.json({ status: 'db_unavailable' }, 503)
  }

  const orgRuntimeUrl = config.orgRuntime.url
  const dockerProxyUrl = config.userSandbox.dockerProxyUrl
  const extras: Record<string, unknown> = {}

  // Probes run in parallel and stay bounded so an optional dependency can never
  // push readiness past the container healthcheck timeout (5s).
  const [orgReady, dockerReady] = await Promise.all([
    orgRuntimeUrl ? orgRuntimeProbe(orgRuntimeUrl) : undefined,
    dockerProxyUrl
      ? Promise.race([
          createDockerProxyClient(dockerProxyUrl)
            .ping()
            .catch(() => false),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_500)),
        ])
      : undefined,
  ])

  // The Docker host that runs members' cloud computers.
  if (dockerReady !== undefined) {
    extras.cloudComputers = { status: dockerReady ? 'ready' : 'unavailable' }
  }
  if (orgReady !== undefined) {
    extras.orgRuntime = { status: orgReady ? 'ready' : 'unavailable' }
    if (!orgReady && config.orgRuntime.required) {
      return c.json({ status: 'org_runtime_unavailable', ...extras }, 503)
    }
  }

  return c.json({ status: 'ok', ...extras })
})
