import { requireProviderAccess, toProviderConnectionView } from '@/lib/agent/providers'
import { AppError } from '@/lib/errors'

import {
  assertCanChangeManagers,
  assertCreateProviderAllowed,
  resolveUpdateAuditAction,
  sanitizeProviderAccess,
} from './routes-providers-helpers'

import type { ProviderRouteDependencies } from './routes-providers'
import type {
  AccessInput,
  CreateProviderInput,
  UpdateProviderInput,
} from './routes-providers-helpers'
import type { ProviderConnectionView, UpdateProviderConnectionPatch } from '@/lib/agent/providers'
import type { NgertiinTeamRole } from '@/lib/identity/types'

function checkCustomProvider(baseUrl?: string | null, allowed?: string[]) {
  if (!baseUrl) throw new AppError(400, 'provider_url_required', 'Enter the API base URL.')
  if (!allowed?.length)
    throw new AppError(400, 'provider_models_required', 'Enter at least one model ID.')
}

export async function handleCreateProvider(
  deps: ProviderRouteDependencies,
  actor: { teamId: string; userId: string; role: NgertiinTeamRole },
  input: CreateProviderInput,
): Promise<ProviderConnectionView> {
  assertCreateProviderAllowed(input, actor.role)
  if (input.provider === 'custom-openai')
    checkCustomProvider(input.baseUrl, input.limits?.allowedModels)
  const encryptedSecret = input.apiKey ? deps.encryptSecret(input.apiKey) : undefined
  let access: { everyone: boolean; userIds: string[]; managerIds: string[] } | undefined

  if (input.scope === 'org') {
    const memberIds = new Set((await deps.teamMembers(actor.teamId)).map((member) => member.id))

    access = input.access
      ? sanitizeProviderAccess(memberIds, actor.userId, input.access, [])
      : { everyone: false, userIds: [], managerIds: [] }
  }

  const created = await deps.insertConnection({
    teamId: actor.teamId,
    ownerId: actor.userId,
    scope: input.scope,
    provider: input.provider,
    billingMode: 'api_key',
    backing: 'control_plane_proxy',
    label: input.label,
    status: encryptedSecret ? 'ready' : 'sign_in_required',
    ...(access ? { access } : {}),
    ...(input.limits ? { limits: input.limits } : {}),
    ...(encryptedSecret ? { encryptedSecret } : {}),
    ...(input.baseUrl ? { baseUrl: input.baseUrl } : {}),
  })

  await deps.recordAudit({
    connectionId: created.connectionId,
    teamId: actor.teamId,
    ownerId: created.ownerId,
    scope: created.scope,
    provider: created.provider,
    actorUserId: actor.userId,
    action: 'created',
    ...(created.access ? { previousAccess: null, nextAccess: created.access } : {}),
    metadata: { billingMode: created.billingMode, backing: created.backing, label: created.label },
  })

  return toProviderConnectionView(created, true)
}

function buildUpdatePatch(
  input: UpdateProviderInput,
  currentStatus: string,
  encryptedSecret: UpdateProviderConnectionPatch['encryptedSecret'],
): UpdateProviderConnectionPatch {
  const autoReady =
    encryptedSecret && currentStatus === 'sign_in_required' ? ('ready' as const) : undefined
  const status = input.status ?? autoReady
  const patch: UpdateProviderConnectionPatch = {}

  if (input.label !== undefined) patch.label = input.label
  if (status !== undefined) patch.status = status
  if (input.limits !== undefined) patch.limits = input.limits
  if (encryptedSecret !== undefined) patch.encryptedSecret = encryptedSecret
  if (input.baseUrl !== undefined) patch.baseUrl = input.baseUrl

  return patch
}

export async function handleUpdateProvider(
  deps: ProviderRouteDependencies,
  actor: { teamId: string; userId: string },
  connectionId: string,
  input: UpdateProviderInput,
): Promise<ProviderConnectionView> {
  const { connection } = await requireProviderAccess(
    actor.userId,
    actor.teamId,
    connectionId,
    'manage',
    deps.access,
  )

  const encryptedSecret = input.apiKey ? deps.encryptSecret(input.apiKey) : undefined
  const patch = buildUpdatePatch(input, connection.status, encryptedSecret)

  if (
    connection.provider === 'custom-openai' &&
    patch.baseUrl &&
    patch.baseUrl !== connection.baseUrl &&
    !encryptedSecret
  )
    throw new AppError(400, 'provider_key_required', 'Enter a new key when changing the URL.')
  if (connection.provider === 'custom-openai' && (patch.status ?? connection.status) === 'ready')
    checkCustomProvider(
      patch.baseUrl === undefined ? connection.baseUrl : patch.baseUrl,
      (patch.limits === undefined ? connection.limits : patch.limits)?.allowedModels,
    )
  const updated = await deps.updateConnection(actor.teamId, connectionId, patch)

  if (!updated) throw new AppError(404, 'provider_not_found', 'Provider connection not found')

  await deps.recordAudit({
    connectionId: updated.connectionId,
    teamId: actor.teamId,
    ownerId: updated.ownerId,
    scope: updated.scope,
    provider: updated.provider,
    actorUserId: actor.userId,
    action: resolveUpdateAuditAction(connection.status, updated.status),
    metadata: {
      ...(patch.label !== undefined ? { label: updated.label } : {}),
      ...(patch.status !== undefined ? { status: updated.status } : {}),
      ...(encryptedSecret ? { secretRotated: true } : {}),
    },
  })

  return toProviderConnectionView(updated, true)
}

export async function handleUpdateAccess(
  deps: ProviderRouteDependencies,
  actor: { teamId: string; userId: string; role: NgertiinTeamRole },
  connectionId: string,
  input: AccessInput,
): Promise<ProviderConnectionView> {
  const { connection } = await requireProviderAccess(
    actor.userId,
    actor.teamId,
    connectionId,
    'manage',
    deps.access,
  )

  if (connection.scope !== 'org') {
    throw new AppError(
      400,
      'personal_provider_not_shareable',
      'Personal provider connections cannot be shared with other members',
    )
  }

  const previousAccess = connection.access ?? { everyone: false, userIds: [], managerIds: [] }

  assertCanChangeManagers(connection, actor.userId, actor.role, previousAccess, input.managerIds)
  const memberIds = new Set((await deps.teamMembers(actor.teamId)).map((member) => member.id))
  const nextAccess = sanitizeProviderAccess(
    memberIds,
    connection.ownerId,
    input,
    previousAccess.managerIds,
  )
  const updated = await deps.updateAccess(actor.teamId, connectionId, nextAccess)

  if (!updated) throw new AppError(404, 'provider_not_found', 'Provider connection not found')

  await deps.recordAudit({
    connectionId: updated.connectionId,
    teamId: actor.teamId,
    ownerId: updated.ownerId,
    scope: updated.scope,
    provider: updated.provider,
    actorUserId: actor.userId,
    action: 'access_changed',
    previousAccess,
    nextAccess,
  })

  return toProviderConnectionView(updated, true)
}
