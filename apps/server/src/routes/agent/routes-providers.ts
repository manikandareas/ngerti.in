import { Hono } from 'hono'
import { z } from 'zod'

import { readBoundedBody } from '@/lib/agent/inbound-files'
import {
  defaultProviderAccessDeps,
  insertProviderConnection,
  listProviderAuditEvents,
  listVisibleProviderConnections,
  recordProviderAuditEvent,
  requireProviderAccess,
  revokeProviderConnection,
  toProviderConnectionView,
  updateProviderConnection,
  updateProviderConnectionAccess,
} from '@/lib/agent/providers'
import { encryptDatabaseCredential } from '@/lib/database-credentials'
import { AppError } from '@/lib/errors'
import { getTeamMembers } from '@/lib/identity'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { zv } from '@/lib/validate'

import {
  handleCreateProvider,
  handleUpdateAccess,
  handleUpdateProvider,
} from './routes-providers-handlers'
import {
  baseUrlSchema,
  accessSchema,
  auditQuerySchema,
  connectionParamSchema,
  createProviderSchema,
  updateProviderSchema,
} from './routes-providers-helpers'

import type { ProviderAccessDeps } from '@/lib/agent/providers'
import type { TeamAuthVariables } from '@/middleware/auth'

export type ProviderRouteDependencies = {
  access: ProviderAccessDeps
  teamMembers: (teamId: string) => Promise<{ id: string }[]>
  insertConnection: typeof insertProviderConnection
  updateConnection: typeof updateProviderConnection
  updateAccess: typeof updateProviderConnectionAccess
  revokeConnection: typeof revokeProviderConnection
  encryptSecret: typeof encryptDatabaseCredential
  recordAudit: typeof recordProviderAuditEvent
  listAudit: typeof listProviderAuditEvents
}

const defaultDependencies: ProviderRouteDependencies = {
  access: defaultProviderAccessDeps,
  teamMembers: (teamId) => getTeamMembers(teamId),
  insertConnection: insertProviderConnection,
  updateConnection: updateProviderConnection,
  updateAccess: updateProviderConnectionAccess,
  revokeConnection: revokeProviderConnection,
  encryptSecret: encryptDatabaseCredential,
  recordAudit: recordProviderAuditEvent,
  listAudit: listProviderAuditEvents,
}

/**
 * CRUD & grant routes mounted under `/teams/:teamId/providers`.
 */
export function createProviderRoutes(deps: ProviderRouteDependencies = defaultDependencies) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  // Check only the endpoint and key entered together in this form. Never forward a stored secret.
  routes.post(
    '/check-models',
    zv(
      'json',
      z
        .object({
          baseUrl: baseUrlSchema,
          apiKey: z.string().trim().min(1).max(4096),
        })
        .strict(),
    ),
    async (c) => {
      if (c.get('teamRole') !== 'ADMINISTRATOR')
        throw new AppError(403, 'admin_required', 'Only team administrators can check a provider.')
      const { baseUrl, apiKey } = c.req.valid('json')
      const url = new URL(baseUrl)

      if (url.protocol !== 'https:' || url.search || url.hash)
        throw new AppError(400, 'invalid_request', 'Enter an HTTPS API base URL.')
      let path = url.pathname

      while (path.endsWith('/')) path = path.slice(0, -1)
      url.pathname = `${path}/models`
      try {
        const response = await pinnedFetch(url.href, {
          headers: { authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(8000),
        })

        if (!response.ok) {
          await response.body?.cancel()
          throw new Error('Catalog unavailable')
        }
        const bytes = await readBoundedBody(response, 2 * 1024 * 1024)

        if (!bytes) throw new Error('No catalog')
        const { data } = z
          .object({ data: z.array(z.object({ id: z.string() })) })
          .parse(JSON.parse(new TextDecoder().decode(bytes)))
        const models = [
          ...new Set(data.map((item) => item.id).filter((id) => /^[^,\s]{1,200}$/u.test(id))),
        ].slice(0, 1000)

        return c.json({ models })
      } catch {
        throw new AppError(
          502,
          'model_catalog_unavailable',
          'Could not list models. Check the connection or enter the model ID manually.',
        )
      }
    },
  )

  routes.get('/', async (c) => {
    const visible = await listVisibleProviderConnections(
      c.get('userId'),
      c.get('teamId'),
      deps.access,
    )

    return c.json({
      providers: visible.map(({ connection, canManage }) =>
        toProviderConnectionView(connection, canManage),
      ),
    })
  })

  routes.get('/:connectionId', zv('param', connectionParamSchema), async (c) => {
    const { connection, canManage } = await requireProviderAccess(
      c.get('userId'),
      c.get('teamId'),
      c.req.valid('param').connectionId,
      'use',
      deps.access,
    )

    return c.json({
      provider: toProviderConnectionView(connection, canManage),
    })
  })

  routes.post('/', zv('json', createProviderSchema), async (c) => {
    const provider = await handleCreateProvider(
      deps,
      { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') },
      c.req.valid('json'),
    )

    return c.json({ provider }, 201)
  })

  routes.patch(
    '/:connectionId',
    zv('param', connectionParamSchema),
    zv('json', updateProviderSchema),
    async (c) => {
      const provider = await handleUpdateProvider(
        deps,
        { teamId: c.get('teamId'), userId: c.get('userId') },
        c.req.valid('param').connectionId,
        c.req.valid('json'),
      )

      return c.json({ provider })
    },
  )

  routes.put(
    '/:connectionId/access',
    zv('param', connectionParamSchema),
    zv('json', accessSchema),
    async (c) => {
      const provider = await handleUpdateAccess(
        deps,
        { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') },
        c.req.valid('param').connectionId,
        c.req.valid('json'),
      )

      return c.json({ provider })
    },
  )

  routes.delete('/:connectionId', zv('param', connectionParamSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { connectionId } = c.req.valid('param')
    const { connection } = await requireProviderAccess(
      userId,
      teamId,
      connectionId,
      'manage',
      deps.access,
    )
    const revoked = await deps.revokeConnection(teamId, connectionId)

    if (!revoked) throw new AppError(404, 'provider_not_found', 'Provider connection not found')

    await deps.recordAudit({
      connectionId: revoked.connectionId,
      teamId,
      ownerId: revoked.ownerId,
      scope: revoked.scope,
      provider: revoked.provider,
      actorUserId: userId,
      action: 'revoked',
      ...(connection.access ? { previousAccess: connection.access, nextAccess: null } : {}),
    })

    return c.json({ ok: true, connectionId: revoked.connectionId, status: revoked.status })
  })

  routes.get(
    '/:connectionId/audit',
    zv('param', connectionParamSchema),
    zv('query', auditQuerySchema),
    async (c) => {
      const teamId = c.get('teamId')
      const { connectionId } = c.req.valid('param')

      await requireProviderAccess(c.get('userId'), teamId, connectionId, 'manage', deps.access)
      const entries = await deps.listAudit(teamId, connectionId, c.req.valid('query').limit)

      return c.json({
        entries: entries.map((entry) => ({
          id: entry._id?.toHexString() ?? null,
          connectionId: entry.connectionId,
          teamId: entry.teamId,
          actorUserId: entry.actorUserId,
          action: entry.action,
          previousAccess: entry.previousAccess ?? null,
          nextAccess: entry.nextAccess ?? null,
          metadata: entry.metadata ?? null,
          changedAt: entry.changedAt.toISOString(),
        })),
      })
    },
  )

  return routes
}
