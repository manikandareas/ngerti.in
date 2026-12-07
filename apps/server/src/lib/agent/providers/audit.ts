import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import type { ProviderConnectionAccess, ProviderKind, ProviderScope } from './types'
import type { Collection, ObjectId } from 'mongodb'

export const PROVIDER_AUDIT_ACTIONS = [
  'created',
  'updated',
  'access_changed',
  'revoked',
  'sign_in',
  'sign_out',
] as const

export type ProviderAuditAction = (typeof PROVIDER_AUDIT_ACTIONS)[number]

const PROVIDER_AUDIT_RETENTION_DAYS = 90

export type ProviderAuditEntry = {
  _id?: ObjectId
  connectionId: string
  teamId: string
  ownerId: string
  scope: ProviderScope
  provider: ProviderKind
  actorUserId: string
  action: ProviderAuditAction
  previousAccess?: ProviderConnectionAccess | null
  nextAccess?: ProviderConnectionAccess | null
  metadata?: Record<string, unknown>
  changedAt: Date
}

export const agentProviderAudit = (): Collection<ProviderAuditEntry> =>
  db().collection<ProviderAuditEntry>('agent_provider_audit')

export async function setupProviderAuditIndexes(): Promise<void> {
  const collection = agentProviderAudit()

  await collection.createIndex(
    { teamId: 1, connectionId: 1, changedAt: -1 },
    { name: 'agent_provider_audit_team_connection_recent' },
  )
  await collection.createIndex(
    { changedAt: 1 },
    {
      name: 'agent_provider_audit_ttl',
      expireAfterSeconds: PROVIDER_AUDIT_RETENTION_DAYS * 24 * 60 * 60,
    },
  )
}

export async function recordProviderAuditEvent(
  entry: Omit<ProviderAuditEntry, '_id' | 'changedAt'> & { changedAt?: Date },
): Promise<void> {
  const record: ProviderAuditEntry = {
    ...entry,
    changedAt: entry.changedAt ?? new Date(),
  }

  try {
    await agentProviderAudit().insertOne(record)
  } catch (error) {
    logError('agent.provider_audit.write_failed', error, {
      connectionId: entry.connectionId,
      teamId: entry.teamId,
      action: entry.action,
    })
  }
}

export async function listProviderAuditEvents(
  teamId: string,
  connectionId: string,
  limit = 50,
): Promise<ProviderAuditEntry[]> {
  return agentProviderAudit()
    .find({ teamId, connectionId })
    .sort({ changedAt: -1, _id: -1 })
    .limit(limit)
    .toArray()
}
