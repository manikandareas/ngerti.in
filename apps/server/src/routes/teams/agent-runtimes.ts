import { z } from 'zod'

import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { isLocalRuntimeId, parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { refreshLocalModelCatalog } from '@/lib/agent/devices/local-runtime/instances'
import { listVisibleProviderConnections } from '@/lib/agent/providers/access'
import { boxUpdateStatus } from '@/lib/claude-code-preview/box-update'
import { chatEligibility } from '@/lib/claude-code-preview/chat-eligibility'
import { localRuntimeStatus } from '@/lib/claude-code-preview/local-runtime-catalog'
import { isAllowedRemoteOpenAbUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import {
  listRuntimeInstances,
  requireRuntimeInstance,
  withRuntimeReadiness,
} from '@/lib/claude-code-preview/runtime-catalog'
import {
  deviceMetricsRuntimeId,
  listRuntimeMetricSamples,
} from '@/lib/claude-code-preview/runtime-metrics-store'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { probeExternalRuntimeProvider } from '@/lib/claude-code-preview/runtime-provider-probe'
import {
  removeTeamRuntime,
  renameTeamRuntime,
  setTeamRuntimeStatus,
} from '@/lib/claude-code-preview/runtime-registry'
import {
  requestRuntimeUpdate,
  runtimeStatusWithUpdate,
} from '@/lib/claude-code-preview/runtime-updates'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { runtimeModelQuerySchema } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { isCloud } from '@/lib/instance/cloud'
import { managedSource } from '@/lib/managed-ai/connection'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import { registerBrowserTabRoutes } from './browser-tabs'
import { registerRuntimeDesktopRoutes } from './runtime-desktop'
import { registerRuntimeFileRoutes } from './runtime-files'
import { registerRuntimeQuotaRoutes } from './runtime-quota'
import { runtimeStreamScope } from './runtime-stream-scope'
import { registerRuntimeStreamRoutes } from './runtime-streams'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

const label = z.string().trim().min(1).max(120)
const updateSchema = z
  .object({
    label: label.optional(),
    defaults: z.unknown().optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .strict()

export const probeSchema = z
  .object({
    url: z.string().trim().min(6).max(500),
    authKey: z.string().trim().min(1).max(500),
  })
  .strict()

/**
 * A computer's agent is changed through that computer (its own agent routes), never as a
 * team runtime: answer that plainly instead of "no longer available".
 */
function teamRuntimeId(runtimeId: string): string {
  if (isLocalRuntimeId(runtimeId))
    throw new AppError(
      400,
      'local_agent_not_team_runtime',
      "This agent runs on a computer. Manage it from that computer's agents instead.",
    )

  return runtimeId
}

export function registerAgentRuntimeRoutes(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  registerRuntimeFileRoutes(teamScoped)
  registerRuntimeDesktopRoutes(teamScoped)
  registerBrowserTabRoutes(teamScoped)
  registerRuntimeStreamRoutes(teamScoped, isCloud() ? runtimeStreamScope : undefined)

  teamScoped.get('/agent-runtimes', async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const instances = await listRuntimeInstances(teamId, userId)
    const [runtimes, sources, managed] = await Promise.all([
      withRuntimeReadiness(teamId, instances),
      instances.some(({ provider }) => provider === 'pi' || provider === 'muse-code')
        ? listVisibleProviderConnections(userId, teamId)
        : [],
      instances.some(({ provider }) => provider === 'pi')
        ? managedSource(userId, teamId)
        : undefined,
    ])
    const accounts = managed
      ? [...sources, { connection: managed, canUse: true, canManage: false }]
      : sources

    return c.json({
      runtimes: runtimes.map((runtime) => ({
        ...runtime,
        proxyModels: undefined,
        chat: chatEligibility(runtime, accounts),
      })),
    })
  })
  teamScoped.get(
    '/agent-runtimes/:runtimeId/models',
    zv('query', z.object({ model: z.string().trim().min(1).max(500).optional() })),
    async (c) =>
      c.json(
        await runtimeModelCatalog(
          c.get('teamId'),
          c.req.param('runtimeId'),
          c.req.valid('query').model,
          c.get('userId'),
        ),
      ),
  )
  teamScoped.post('/agent-runtimes/:runtimeId/models/refresh', async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const instance = await requireRuntimeInstance(teamId, c.req.param('runtimeId'), userId)
    const local = instance.kind === 'local' ? parseLocalRuntimeId(instance.id) : undefined

    if (local?.userId !== userId) return c.json({ changed: false })
    const changed = await refreshLocalModelCatalog({
      userId,
      actorId: userId,
      teamId,
      deviceId: local.deviceId,
    })

    return c.json({ changed })
  })
  // A conversation that has not started yet picks from the runtime's own choices.
  teamScoped.get(
    '/agent-runtimes/:runtimeId/model-config',
    zv('query', runtimeModelQuerySchema),
    async (c) => {
      const { providerConnectionId, ...pick } = c.req.valid('query')
      const { options, reason } = await offeredSessionConfig(
        (model) =>
          runtimeModelCatalog(
            c.get('teamId'),
            c.req.param('runtimeId'),
            model,
            c.get('userId'),
            providerConnectionId,
          ),
        pick,
      )

      return c.json({ status: 'dormant', options, ...(reason ? { reason } : {}) })
    },
  )
  teamScoped.get(
    '/agent-runtimes/:runtimeId/metrics',
    zv('query', z.object({ hours: z.coerce.number().int().min(1).max(168).default(1) })),
    async (c) => {
      // With the actor, so a Box's agents are found as well.
      const instance = await requireRuntimeInstance(
        c.get('teamId'),
        c.req.param('runtimeId'),
        c.get('userId'),
      )
      const local = instance.kind === 'local' ? parseLocalRuntimeId(instance.id) : undefined
      const { hours } = c.req.valid('query')

      return c.json({
        // A local agent shows the computer it runs on; every agent there shares one series.
        samples: await listRuntimeMetricSamples(
          local ? deviceMetricsRuntimeId(local.userId, local.deviceId) : instance.id,
          Date.now() - hours * 3_600_000,
        ),
      })
    },
  )
  registerRuntimeQuotaRoutes(teamScoped)
  teamScoped.get('/agent-runtimes/:runtimeId/status', async (c) => {
    const instance = await requireRuntimeInstance(
      c.get('teamId'),
      c.req.param('runtimeId'),
      c.get('userId'),
    )

    if (instance.kind === 'local') {
      const runtimeUpdate = await boxUpdateStatus(instance.id)
      const status = await localRuntimeStatus(instance.id)

      // Sign-in waits here for the agent to answer, and a paused Box never would.
      if (!isCloud() && !status.online && c.req.query('wake') === '1')
        await wakeOfflineBox(instance.id)

      return c.json({ ...status, ...(runtimeUpdate ? { runtimeUpdate } : {}) })
    }

    return c.json(await runtimeStatusWithUpdate(c.get('teamId'), c.get('userId'), instance))
  })
  teamScoped.post(
    '/agent-runtimes/:runtimeId/update',
    requireTeamRole('ADMINISTRATOR'),
    async (c) => {
      // With the actor, so a Box's agents (local runtimes) are found as well.
      const instance = await requireRuntimeInstance(
        c.get('teamId'),
        c.req.param('runtimeId'),
        c.get('userId'),
      )

      return c.json(await requestRuntimeUpdate(c.get('teamId'), instance, c.get('userId')), 202)
    },
  )

  registerRuntimeManagement(teamScoped)
}

function registerRuntimeManagement(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  // Lets the self-hosted connect form detect an unregistered runtime's agent
  // before submitting, instead of asking the operator to pick it. Persists
  // nothing; a failed or inconclusive probe just leaves `provider: null` for
  // the form to fall back to asking.
  teamScoped.post(
    '/agent-runtimes/probe-provider',
    requireTeamRole('ADMINISTRATOR'),
    zv('json', probeSchema),
    async (c) => {
      const { url, authKey } = c.req.valid('json')

      if (!isAllowedRemoteOpenAbUrl(url))
        throw new AppError(
          422,
          'invalid_runtime_url',
          'Runtime URL must be wss://, or ws:// on a *.svc cluster-internal host.',
        )

      return c.json({ provider: (await probeExternalRuntimeProvider(url, authKey)) ?? null })
    },
  )
  teamScoped.post('/agent-runtimes', requireTeamRole('ADMINISTRATOR'), () => {
    throw new AppError(
      410,
      'managed_runtime_retired',
      'Managed runtimes are being retired. Add a computer from Ngertiin or connect your own computer instead.',
    )
  })
  teamScoped.patch(
    '/agent-runtimes/:runtimeId',
    requireTeamRole('ADMINISTRATOR'),
    zv('json', updateSchema),
    async (c) => {
      const teamId = c.get('teamId')
      const instance = await requireRuntimeInstance(teamId, teamRuntimeId(c.req.param('runtimeId')))
      const patch = c.req.valid('json')

      if (
        instance.kind === 'development' &&
        (patch.label !== undefined || patch.status !== undefined)
      )
        throw new AppError(
          400,
          'invalid_request',
          'Manage this agent in the local development configuration',
        )
      if (instance.kind === 'external') {
        if (patch.label !== undefined) await renameTeamRuntime(teamId, instance.id, patch.label)
        if (patch.status !== undefined)
          await setTeamRuntimeStatus(teamId, instance.id, patch.status)
      }

      return c.json(await requireRuntimeInstance(teamId, instance.id))
    },
  )
  teamScoped.delete('/agent-runtimes/:runtimeId', requireTeamRole('ADMINISTRATOR'), async (c) => {
    const teamId = c.get('teamId')
    const instance = await requireRuntimeInstance(teamId, teamRuntimeId(c.req.param('runtimeId')))

    if (instance.kind === 'development')
      throw new AppError(
        400,
        'invalid_request',
        'Manage this agent in the local development configuration',
      )
    await removeTeamRuntime(teamId, instance.id)

    return c.body(null, 204)
  })
}
