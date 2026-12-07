import { Hono } from 'hono'

import {
  defaultSandboxOrchestratorDeps,
  ensureUserSandboxRunning,
  isUserSandboxConfigured,
  pauseUserSandbox,
  toUserSandboxView,
} from '@/lib/agent/sandboxes'

import type { SandboxOrchestratorDeps } from '@/lib/agent/sandboxes'
import type { TeamAuthVariables } from '@/middleware/auth'

/**
 * Self-service Per-User VPS Sandbox routes mounted at `/teams/:teamId/sandbox`.
 * Every route strictly scopes to `c.get('userId')` so no org member or admin
 * can inspect, wake, or pause another member's private VPS sandbox.
 */
export function createUserSandboxRoutes(
  getDeps: () => SandboxOrchestratorDeps = defaultSandboxOrchestratorDeps,
) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  routes.get('/', async (c) => {
    const deps = getDeps()
    const enabled = Boolean(deps.docker || isUserSandboxConfigured(deps.config))
    const doc = await deps.store.findByOwner(c.get('teamId'), c.get('userId'))

    return c.json(toUserSandboxView(doc, enabled))
  })

  routes.post('/wake', async (c) => {
    const deps = getDeps()
    const { doc } = await ensureUserSandboxRunning(c.get('teamId'), c.get('userId'), { deps })

    return c.json(toUserSandboxView(doc, true))
  })

  routes.post('/pause', async (c) => {
    const deps = getDeps()
    const enabled = Boolean(deps.docker || isUserSandboxConfigured(deps.config))
    const doc = await pauseUserSandbox(c.get('teamId'), c.get('userId'), 'manual', deps)

    return c.json(toUserSandboxView(doc, enabled))
  })

  return routes
}
