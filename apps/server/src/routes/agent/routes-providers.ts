import { Hono } from 'hono'

import {
  cancelProviderConnectionLogin,
  defaultProviderAccessDeps,
  defaultProviderLoginDeps,
  getProviderConnectionLogin,
  getProviderSlotRuntimeState,
  insertProviderConnection,
  listProviderAuditEvents,
  listVisibleProviderConnections,
  providerSandboxKey,
  recordProviderAuditEvent,
  requireProviderAccess,
  revokeProviderConnection,
  startProviderConnectionLogin,
  submitProviderConnectionLoginCode,
  toProviderConnectionView,
  updateProviderConnection,
  updateProviderConnectionAccess,
} from '@/lib/agent/providers'
import { deprovisionUserSandboxOnOffboard } from '@/lib/agent/sandboxes'
import { encryptDatabaseCredential } from '@/lib/database-credentials'
import { AppError } from '@/lib/errors'
import { getTeamMembers } from '@/lib/identity'
import { zv } from '@/lib/validate'

import {
  handleCreateProvider,
  handleUpdateAccess,
  handleUpdateProvider,
} from './routes-providers-handlers'
import {
  accessSchema,
  auditQuerySchema,
  connectionParamSchema,
  createProviderSchema,
  loginCancelSchema,
  loginCodeSchema,
  updateProviderSchema,
} from './routes-providers-helpers'

import type { ProviderAccessDeps, ProviderLoginDeps } from '@/lib/agent/providers'
import type { TeamAuthVariables } from '@/middleware/auth'

export type ProviderRouteDependencies = {
  access: ProviderAccessDeps
  login?: ProviderLoginDeps
  teamMembers: (teamId: string) => Promise<{ id: string }[]>
  insertConnection: typeof insertProviderConnection
  updateConnection: typeof updateProviderConnection
  updateAccess: typeof updateProviderConnectionAccess
  revokeConnection: typeof revokeProviderConnection
  encryptSecret: typeof encryptDatabaseCredential
  recordAudit: typeof recordProviderAuditEvent
  listAudit: typeof listProviderAuditEvents
  /** Removes a revoked org subscription's container so its login leaves the VPS. */
  releaseSlot?: (teamId: string, sandboxKey: string) => Promise<unknown>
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
  releaseSlot: (teamId, sandboxKey) => deprovisionUserSandboxOnOffboard(teamId, sandboxKey, 'manual'),
}

/**
 * CRUD & grant routes mounted under `/teams/:teamId/providers`.
 */
export function createProviderRoutes(deps: ProviderRouteDependencies = defaultDependencies) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  routes.get('/', async (c) => {
    const visible = await listVisibleProviderConnections(
      c.get('userId'),
      c.get('teamId'),
      deps.access,
    )

    return c.json({
      providers: visible.map(({ connection, canManage }) =>
        toProviderConnectionView(
          connection,
          canManage,
          connection.billingMode === 'subscription'
            ? getProviderSlotRuntimeState(connection)
            : undefined,
        ),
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
      provider: toProviderConnectionView(
        connection,
        canManage,
        connection.billingMode === 'subscription'
          ? getProviderSlotRuntimeState(connection)
          : undefined,
      ),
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
    if (revoked.backing === 'vps_org_slot' && deps.releaseSlot) {
      const sandboxKey = providerSandboxKey(revoked)

      if (sandboxKey) await deps.releaseSlot(teamId, sandboxKey)
    }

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

  const loginDeps = (): ProviderLoginDeps =>
    deps.login ?? {
      ...defaultProviderLoginDeps,
      access: deps.access,
      updateConnection: deps.updateConnection,
      recordAudit: deps.recordAudit,
    }

  routes.post('/:connectionId/login', zv('param', connectionParamSchema), async (c) => {
    c.header('Cache-Control', 'no-store')
    const status = await startProviderConnectionLogin(
      c.get('teamId'),
      c.req.valid('param').connectionId,
      c.get('userId'),
      loginDeps(),
    )

    return c.json(status, 202)
  })

  routes.get('/:connectionId/login', zv('param', connectionParamSchema), async (c) => {
    c.header('Cache-Control', 'no-store')
    const status = await getProviderConnectionLogin(
      c.get('teamId'),
      c.req.valid('param').connectionId,
      c.get('userId'),
      loginDeps(),
    )

    return c.json(status)
  })

  routes.post(
    '/:connectionId/login/code',
    zv('param', connectionParamSchema),
    zv('json', loginCodeSchema),
    async (c) => {
      c.header('Cache-Control', 'no-store')
      const { attemptId, code } = c.req.valid('json')
      const status = await submitProviderConnectionLoginCode(
        c.get('teamId'),
        c.req.valid('param').connectionId,
        c.get('userId'),
        attemptId,
        code,
        loginDeps(),
      )

      return c.json(status)
    },
  )

  routes.delete(
    '/:connectionId/login',
    zv('param', connectionParamSchema),
    zv('json', loginCancelSchema),
    async (c) => {
      await cancelProviderConnectionLogin(
        c.get('teamId'),
        c.req.valid('param').connectionId,
        c.get('userId'),
        c.req.valid('json').attemptId,
        loginDeps(),
      )

      return c.body(null, 204)
    },
  )

  return routes
}
