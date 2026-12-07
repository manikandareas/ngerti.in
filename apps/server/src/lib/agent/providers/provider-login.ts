import { randomUUID } from 'node:crypto'

import { ensureUserSandboxRunning } from '@/lib/agent/sandboxes'
import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import { driveControlRuntimeLogin } from '@/lib/claude-code-preview/runtime-login-control'
import { resolveTeamRuntimeEndpoints } from '@/lib/claude-code-preview/runtime-registry'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { defaultProviderAccessDeps, requireProviderAccess } from './access'
import { recordProviderAuditEvent } from './audit'
import { clearProviderSlotRateLimit } from './slot-concurrency'
import { updateProviderConnection } from './store'

import type { ProviderAccessDeps } from './access'
import type { ProviderConnection, ProviderKind } from './types'
import type { RuntimeLoginFrame, RuntimeLoginStep } from '@/lib/claude-code-preview/runtime-login-step'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'
import type { Collection } from 'mongodb'

const LOGIN_TTL_MS = 15 * 60_000

const SUBSCRIPTION_OPENAB_PROVIDER: Partial<Record<ProviderKind, OpenAbProvider>> = {
  codex: 'codex',
  'claude-code': 'claude-code',
  opencode: 'opencode',
  pi: 'pi',
}

export type ProviderLoginState =
  | 'idle'
  | 'starting'
  | 'awaiting_authorization'
  | 'connected'
  | 'failed'
  | 'cancelled'

export type ProviderLoginDoc = {
  _id: string
  teamId: string
  connectionId: string
  provider: ProviderKind
  attemptId: string
  actorId: string
  hostId: string
  state: Exclude<ProviderLoginState, 'idle'>
  verificationUri?: string
  userCode?: string
  authorizationUrl?: string
  step?: RuntimeLoginStep
  accountLabel?: string
  planLabel?: string
  error?: string
  expiresAt: Date
  updatedAt: Date
}

export type ProviderLoginStatusView = {
  state: ProviderLoginState
  attemptId?: string
  provider?: ProviderKind
  verificationUri?: string
  userCode?: string
  authorizationUrl?: string
  step?: RuntimeLoginStep
  accountLabel?: string
  planLabel?: string
  error?: string
  expiresAt?: string
}

export type ProviderLoginCompletion = {
  hostId?: string
  accountLabel?: string
  planLabel?: string
}

export type ProviderLoginDriver = {
  resolveHost: (teamId: string, connection: ProviderConnection) => Promise<{ hostId: string; endpoint?: TeamRuntimeEndpoint }>
  run: (params: {
    teamId: string
    connection: ProviderConnection
    attemptId: string
    hostId: string
    endpoint?: TeamRuntimeEndpoint
    signal: AbortSignal
    onFrame: (frame: RuntimeLoginFrame) => void
  }) => Promise<ProviderLoginCompletion | void>
  sendInput?: (params: {
    teamId: string
    connection: ProviderConnection
    attemptId: string
    hostId: string
    endpoint?: TeamRuntimeEndpoint
    code: string
  }) => Promise<void>
}

export type ProviderLoginDeps = {
  access: ProviderAccessDeps
  updateConnection: typeof updateProviderConnection
  recordAudit: typeof recordProviderAuditEvent
  driver: ProviderLoginDriver
  collection?: () => Collection<ProviderLoginDoc>
}

const activeAttempts = new Map<string, { controller: AbortController; hostId: string; endpoint?: TeamRuntimeEndpoint }>()

const providerLogins = (): Collection<ProviderLoginDoc> =>
  db().collection<ProviderLoginDoc>('agent_provider_logins')

function docId(teamId: string, connectionId: string): string {
  return `${teamId}:${connectionId}`
}

export function toProviderLoginStatusView(doc: ProviderLoginDoc | null): ProviderLoginStatusView {
  if (!doc) return { state: 'idle' }
  if (
    (doc.state === 'starting' || doc.state === 'awaiting_authorization') &&
    doc.expiresAt.getTime() <= Date.now()
  ) {
    return {
      state: 'failed',
      attemptId: doc.attemptId,
      provider: doc.provider,
      error: 'Sign-in timed out. Start again to get a fresh code.',
    }
  }

  return {
    state: doc.state,
    attemptId: doc.attemptId,
    provider: doc.provider,
    ...(doc.verificationUri ? { verificationUri: doc.verificationUri } : {}),
    ...(doc.userCode ? { userCode: doc.userCode } : {}),
    ...(doc.authorizationUrl ? { authorizationUrl: doc.authorizationUrl } : {}),
    ...(doc.step ? { step: doc.step } : {}),
    ...(doc.accountLabel ? { accountLabel: doc.accountLabel } : {}),
    ...(doc.planLabel ? { planLabel: doc.planLabel } : {}),
    ...(doc.error ? { error: doc.error } : {}),
    expiresAt: doc.expiresAt.toISOString(),
  }
}

const defaultProviderLoginDriver: ProviderLoginDriver = {
  async resolveHost(teamId, connection) {
    const openabProvider = SUBSCRIPTION_OPENAB_PROVIDER[connection.provider]

    if (!openabProvider) {
      throw new AppError(
        400,
        'provider_login_unsupported',
        `Browser sign-in relay is not supported for ${connection.provider}`,
      )
    }
    if (connection.backing === 'local_device') {
      throw new AppError(
        400,
        'provider_login_local_only',
        'Zero-trust local providers authenticate directly on your Mac (Full Local Runtime) so credentials never touch the VPS.',
      )
    }
    if (connection.backing === 'vps_user_sandbox') {
      if (connection.scope !== 'personal') {
        throw new AppError(
          403,
          'invalid_provider_backing',
          'Per-user VPS sandboxes only host personal provider connections',
        )
      }
      const { doc, endpoint } = await ensureUserSandboxRunning(teamId, connection.ownerId, {
        provider: openabProvider,
        purpose: 'control',
      })

      return {
        hostId: doc.containerName,
        endpoint,
      }
    }

    const endpoints = await resolveTeamRuntimeEndpoints(teamId, openabProvider, 'control')
    const endpoint = endpoints[0]

    if (!endpoint) {
      throw new AppError(
        503,
        'org_runtime_unavailable',
        'No Org VPS Runtime is connected for this provider. Start the Org VPS Runtime profile and connect it first.',
      )
    }

    return {
      hostId: endpoint.runtimeId ?? endpoint.url,
      endpoint,
    }
  },

  async run({ teamId, connection, attemptId, endpoint, signal, onFrame }) {
    const openabProvider = SUBSCRIPTION_OPENAB_PROVIDER[connection.provider]

    if (!endpoint || !openabProvider) {
      throw new AppError(503, 'org_runtime_unavailable', 'Org VPS Runtime control channel is unavailable')
    }
    const client = await controlRegistry.acquire(teamId, endpoint)

    await driveControlRuntimeLogin(
      client,
      onFrame,
      signal,
      {
        _id: docId(teamId, connection.connectionId),
        teamId,
        runtimeId: endpoint.runtimeId ?? connection.connectionId,
        userId: connection.ownerId,
        attemptId,
        state: 'starting',
        expiresAt: new Date(Date.now() + LOGIN_TTL_MS),
      },
      'Sign-in did not complete. Retry and verify the Org VPS Runtime is reachable.',
      openabProvider === 'opencode' || openabProvider === 'pi',
    )

    return {
      hostId: endpoint.runtimeId ?? endpoint.url,
      planLabel: 'Subscription',
    }
  },

  async sendInput({ teamId, attemptId, endpoint, code }) {
    if (!endpoint) {
      throw new AppError(503, 'org_runtime_unavailable', 'Org VPS Runtime control channel is unavailable')
    }
    const client = await controlRegistry.acquire(teamId, endpoint)

    await client.runtimeLoginInput(attemptId, code)
  },
}

export const defaultProviderLoginDeps: ProviderLoginDeps = {
  access: defaultProviderAccessDeps,
  updateConnection: updateProviderConnection,
  recordAudit: recordProviderAuditEvent,
  driver: defaultProviderLoginDriver,
}

function assertSubscriptionLoginEligible(connection: ProviderConnection): void {
  if (connection.backing === 'local_device') {
    throw new AppError(
      400,
      'provider_login_local_only',
      'Zero-trust local providers authenticate directly on your Mac (Full Local Runtime) so credentials never touch the VPS.',
    )
  }
  if (connection.billingMode !== 'subscription') {
    throw new AppError(
      400,
      'provider_login_unsupported',
      'Browser sign-in relay applies only to subscription provider connections',
    )
  }
  if (!SUBSCRIPTION_OPENAB_PROVIDER[connection.provider]) {
    throw new AppError(
      400,
      'provider_login_unsupported',
      `Browser sign-in relay is not supported for ${connection.provider}`,
    )
  }
}

/**
 * Starts a headless browser sign-in relay for an Org/Personal Subscription
 * ProviderConnection (Codex device-code primary; Claude Code / OpenCode / Pi OAuth).
 */
export async function startProviderConnectionLogin(
  teamId: string,
  connectionId: string,
  actorId: string,
  deps: ProviderLoginDeps = defaultProviderLoginDeps,
): Promise<ProviderLoginStatusView> {
  const { connection } = await requireProviderAccess(
    actorId,
    teamId,
    connectionId,
    'manage',
    deps.access,
  )

  assertSubscriptionLoginEligible(connection)
  const { hostId, endpoint } = await deps.driver.resolveHost(teamId, connection)
  const col = (deps.collection ?? providerLogins)()
  const id = docId(teamId, connectionId)
  const attemptId = randomUUID()
  const now = new Date()
  const doc: ProviderLoginDoc = {
    _id: id,
    teamId,
    connectionId,
    provider: connection.provider,
    attemptId,
    actorId,
    hostId,
    state: 'starting',
    expiresAt: new Date(now.getTime() + LOGIN_TTL_MS),
    updatedAt: now,
  }

  // Abort any prior in-flight attempt on this slot before replacing it.
  activeAttempts.get(id)?.controller.abort()

  await col.replaceOne({ _id: id }, doc, { upsert: true })

  const controller = new AbortController()

  activeAttempts.set(id, { controller, hostId, endpoint })

  const timeout = setTimeout(() => controller.abort(), LOGIN_TTL_MS)

  void (async () => {
    let authenticated = false
    let updates = Promise.resolve()

    try {
      const completion = await deps.driver.run({
        teamId,
        connection,
        attemptId,
        hostId,
        endpoint,
        signal: controller.signal,
        onFrame: (frame) => {
          if (frame.type === 'authenticated') {
            authenticated = true

            return
          }
          if (frame.type === 'error') {
            throw new AppError(422, 'provider_login_failed', frame.message)
          }
          const $set: Record<string, unknown> = { updatedAt: new Date() }

          if (frame.type === 'device') {
            $set.state = 'awaiting_authorization'
            $set.verificationUri = frame.verificationUri
            $set.userCode = frame.userCode
          } else if (frame.type === 'authorize') {
            $set.state = 'awaiting_authorization'
            $set.authorizationUrl = frame.url
          } else if (frame.type === 'step') {
            $set.state = 'awaiting_authorization'
            $set.step = frame.step
          }

          updates = updates.then(async () => {
            await col.updateOne({ _id: id, attemptId }, { $set })
          })
        },
      })

      await updates
      if (controller.signal.aborted) throw new AppError(409, 'cancelled', 'Sign-in cancelled')
      if (!authenticated) throw new Error('Sign-in did not complete')

      const verifiedAt = new Date()
      const slotRef = {
        hostId: completion?.hostId ?? hostId,
        slotId: connectionId,
        ...(completion?.accountLabel ? { accountLabel: completion.accountLabel } : {}),
        ...(completion?.planLabel ? { planLabel: completion.planLabel } : {}),
        lastVerifiedAt: verifiedAt,
      }

      await deps.updateConnection(teamId, connectionId, {
        status: 'ready',
        slotRef,
        rateLimit: null,
      })
      await clearProviderSlotRateLimit(teamId, connectionId, deps.updateConnection)
      await deps.recordAudit({
        connectionId,
        teamId,
        ownerId: connection.ownerId,
        scope: connection.scope,
        provider: connection.provider,
        actorUserId: actorId,
        action: 'sign_in',
        metadata: {
          hostId: slotRef.hostId,
          slotId: slotRef.slotId,
          ...(slotRef.planLabel ? { planLabel: slotRef.planLabel } : {}),
        },
      })
      await col.updateOne(
        { _id: id, attemptId },
        {
          $set: {
            state: 'connected',
            ...(slotRef.accountLabel ? { accountLabel: slotRef.accountLabel } : {}),
            ...(slotRef.planLabel ? { planLabel: slotRef.planLabel } : {}),
            updatedAt: verifiedAt,
          },
          $unset: { verificationUri: '', userCode: '', authorizationUrl: '', step: '', error: '' },
        },
      )
    } catch (error) {
      const isCancelled = controller.signal.aborted
      const message =
        error instanceof AppError
          ? error.message
          : 'Sign-in did not complete. Retry and check that the Org VPS Runtime is online.'

      await col
        .updateOne(
          { _id: id, attemptId, state: { $in: ['starting', 'awaiting_authorization'] } },
          {
            $set: {
              state: isCancelled ? 'cancelled' : 'failed',
              ...(isCancelled ? {} : { error: message }),
              updatedAt: new Date(),
            },
            $unset: { verificationUri: '', userCode: '', authorizationUrl: '', step: '' },
          },
        )
        .catch(() => undefined)
    } finally {
      clearTimeout(timeout)
      if (activeAttempts.get(id)?.controller === controller) {
        activeAttempts.delete(id)
      }
    }
  })()

  return toProviderLoginStatusView(doc)
}

export async function getProviderConnectionLogin(
  teamId: string,
  connectionId: string,
  actorId: string,
  deps: ProviderLoginDeps = defaultProviderLoginDeps,
): Promise<ProviderLoginStatusView> {
  await requireProviderAccess(actorId, teamId, connectionId, 'manage', deps.access)
  const col = (deps.collection ?? providerLogins)()
  const doc = await col.findOne({ _id: docId(teamId, connectionId) })

  return toProviderLoginStatusView(doc)
}

export async function submitProviderConnectionLoginCode(
  teamId: string,
  connectionId: string,
  actorId: string,
  attemptId: string,
  code: string,
  deps: ProviderLoginDeps = defaultProviderLoginDeps,
): Promise<ProviderLoginStatusView> {
  const { connection } = await requireProviderAccess(
    actorId,
    teamId,
    connectionId,
    'manage',
    deps.access,
  )
  const col = (deps.collection ?? providerLogins)()
  const id = docId(teamId, connectionId)
  const doc = await col.findOne({ _id: id })

  if (!doc || doc.attemptId !== attemptId || doc.state !== 'awaiting_authorization') {
    throw new AppError(409, 'provider_login_not_awaiting_code', 'No active sign-in attempt is awaiting a code')
  }
  const active = activeAttempts.get(id)

  if (!deps.driver.sendInput) {
    throw new AppError(400, 'provider_login_input_unsupported', 'This sign-in flow does not accept pasted codes')
  }
  await deps.driver.sendInput({
    teamId,
    connection,
    attemptId,
    hostId: active?.hostId ?? doc.hostId,
    endpoint: active?.endpoint,
    code,
  })

  return toProviderLoginStatusView(doc)
}

export async function cancelProviderConnectionLogin(
  teamId: string,
  connectionId: string,
  actorId: string,
  attemptId: string,
  deps: ProviderLoginDeps = defaultProviderLoginDeps,
): Promise<void> {
  await requireProviderAccess(actorId, teamId, connectionId, 'manage', deps.access)
  const col = (deps.collection ?? providerLogins)()
  const id = docId(teamId, connectionId)
  const result = await col.updateOne(
    { _id: id, attemptId, state: { $in: ['starting', 'awaiting_authorization'] } },
    {
      $set: { state: 'cancelled', updatedAt: new Date() },
      $unset: { verificationUri: '', userCode: '', authorizationUrl: '', step: '' },
    },
  )

  if (result.matchedCount > 0) {
    activeAttempts.get(id)?.controller.abort()
  }
}
