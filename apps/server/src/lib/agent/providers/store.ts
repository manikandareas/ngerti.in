import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import type {
  ProviderBacking,
  ProviderBillingMode,
  ProviderConnection,
  ProviderConnectionAccess,
  ProviderConnectionLimits,
  ProviderKind,
  ProviderRateLimitState,
  ProviderScope,
  ProviderSlotRef,
  ProviderStatus,
} from './types'
import type { EncryptedEnvelope } from '@/models'
import type { Collection } from 'mongodb'

export const agentProviderConnections = (): Collection<ProviderConnection> =>
  db().collection<ProviderConnection>('agent_provider_connections')

export async function setupProviderConnectionIndexes(): Promise<void> {
  const collection = agentProviderConnections()

  await collection.createIndex(
    { teamId: 1, scope: 1, ownerId: 1, archivedAt: 1 },
    { name: 'agent_provider_connections_team_scope_owner_archived' },
  )
  await collection.createIndex(
    { _id: 1, teamId: 1 },
    { name: 'agent_provider_connections_id_team' },
  )
  await collection.createIndex(
    { teamId: 1, connectionId: 1 },
    { unique: true, name: 'agent_provider_connections_team_connection_unique' },
  )
}

export type CreateProviderConnectionRecord = {
  connectionId?: string
  teamId: string
  ownerId: string
  scope: ProviderScope
  provider: ProviderKind
  billingMode: ProviderBillingMode
  backing: ProviderBacking
  label: string
  status: ProviderStatus
  access?: ProviderConnectionAccess
  limits?: ProviderConnectionLimits
  encryptedSecret?: EncryptedEnvelope
  baseUrl?: string
  slotRef?: ProviderSlotRef
}

export async function insertProviderConnection(
  input: CreateProviderConnectionRecord,
): Promise<ProviderConnection> {
  const now = new Date()
  const doc: ProviderConnection = {
    connectionId: input.connectionId ?? randomUUID(),
    teamId: input.teamId,
    ownerId: input.ownerId,
    scope: input.scope,
    provider: input.provider,
    billingMode: input.billingMode,
    backing: input.backing,
    label: input.label,
    status: input.status,
    ...(input.scope === 'org'
      ? { access: input.access ?? { everyone: false, userIds: [], managerIds: [] } }
      : {}),
    ...(input.limits ? { limits: input.limits } : {}),
    ...(input.billingMode === 'api_key' && input.encryptedSecret
      ? { encryptedSecret: input.encryptedSecret }
      : {}),
    ...(input.baseUrl ? { baseUrl: input.baseUrl } : {}),
    ...(input.slotRef ? { slotRef: input.slotRef } : {}),
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  await agentProviderConnections().insertOne(doc)

  return doc
}

export async function findProviderConnection(
  teamId: string,
  connectionId: string,
  options: { includeArchived?: boolean } = {},
): Promise<ProviderConnection | null> {
  return agentProviderConnections().findOne({
    teamId,
    connectionId,
    ...(options.includeArchived ? {} : { archivedAt: null }),
  })
}

export async function listActiveTeamProviderConnections(
  teamId: string,
): Promise<ProviderConnection[]> {
  return agentProviderConnections()
    .find({ teamId, archivedAt: null })
    .sort({ createdAt: -1 })
    .toArray()
}

export type UpdateProviderConnectionPatch = {
  label?: string
  status?: Exclude<ProviderStatus, 'revoked'>
  limits?: ProviderConnectionLimits | null
  encryptedSecret?: EncryptedEnvelope
  baseUrl?: string | null
  slotRef?: ProviderSlotRef | null
  rateLimit?: ProviderRateLimitState | null
}

export async function updateProviderConnection(
  teamId: string,
  connectionId: string,
  patch: UpdateProviderConnectionPatch,
): Promise<ProviderConnection | null> {
  const $set: Record<string, unknown> = { updatedAt: new Date() }
  const $unset: Record<string, ''> = {}

  if (patch.label !== undefined) $set.label = patch.label
  if (patch.status !== undefined) $set.status = patch.status
  if (patch.limits === null) $unset.limits = ''
  else if (patch.limits !== undefined) $set.limits = patch.limits
  if (patch.encryptedSecret !== undefined) $set.encryptedSecret = patch.encryptedSecret
  if (patch.baseUrl === null) $unset.baseUrl = ''
  else if (patch.baseUrl !== undefined) $set.baseUrl = patch.baseUrl
  if (patch.slotRef === null) $unset.slotRef = ''
  else if (patch.slotRef !== undefined) $set.slotRef = patch.slotRef
  if (patch.rateLimit === null) $unset.rateLimit = ''
  else if (patch.rateLimit !== undefined) $set.rateLimit = patch.rateLimit

  return agentProviderConnections().findOneAndUpdate(
    { teamId, connectionId, archivedAt: null },
    { $set, ...(Object.keys($unset).length ? { $unset } : {}) },
    { returnDocument: 'after' },
  )
}

export async function updateProviderConnectionAccess(
  teamId: string,
  connectionId: string,
  access: ProviderConnectionAccess,
): Promise<ProviderConnection | null> {
  return agentProviderConnections().findOneAndUpdate(
    { teamId, connectionId, scope: 'org', archivedAt: null },
    { $set: { access, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
}

export async function revokeProviderConnection(
  teamId: string,
  connectionId: string,
): Promise<ProviderConnection | null> {
  const now = new Date()

  return agentProviderConnections().findOneAndUpdate(
    { teamId, connectionId, archivedAt: null },
    { $set: { status: 'revoked', archivedAt: now, updatedAt: now } },
    { returnDocument: 'after' },
  )
}
