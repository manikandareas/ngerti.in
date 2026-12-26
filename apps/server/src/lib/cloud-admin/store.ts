import { db } from '@/lib/db'
import { visitors, waitlist } from '@/lib/waitlist-store'

import type { ActionResult, Service } from './contract'
import type { Member, Unit } from '@/lib/billing/records'
import type { EncryptedSecret } from '@/lib/byos/secrets/shared'

export type Owner = {
  _id: 'owner'
  userId: string
  password: string
  factor: EncryptedSecret
  lastStep: number
  recovery: string[]
  epoch: number
  disabled?: boolean
  pending?: { challenge: string; factor: EncryptedSecret; expires: Date }
  fence?: string
}

export type OwnerSession = {
  _id: string
  ref: string
  userId: string
  epoch: number
  stopOnly?: boolean
  issued: Date
  seen: Date
  expires: Date
  revoked?: Date
}

export type { Service } from './contract'
export type Policy = {
  _id: string
  revision: number
  fence?: string
  stops: Partial<Record<Service, string>>
  until?: Date
  members?: Record<string, Date>
  limits?: Record<Unit, number>
}

export type Rotation = {
  _id: string
  ref: string
  destination: 'secret_manager'
  owner: 'platform'
  model: 'flash-v1'
  requestedAt: Date
  state: 'queued' | 'confirmed' | 'failed'
  confirmedAt?: Date
  lastUsed?: Date
  expires?: Date
}

export type AuditRow = {
  _id: string
  at: Date
  actor: 'owner' | 'unknown' | 'system'
  action: string
  outcome: 'allowed' | 'denied'
  teamId?: string
  subject?: string
  reason?: string
  caseRef?: string
  before?: string
  after?: string
  code?: string
}

export type Incident = Member & {
  ownerAlert?: 'queued' | 'sending' | 'accepted' | 'uncertain'
  alertClaimedAt?: Date
  _id: string
  ref: string
  kind:
    | 'notification_failed'
    | 'routine_blocked'
    | 'pending_usage'
    | 'supplier_unknown'
    | 'rotation_requested'
    | 'ledger_mismatch'
    | 'setup_failed'
    | 'usage_loss'
    | 'unmatched_machine'
    | 'stop_pending'
    | 'budget_warning'
    | 'budget_stop'
    | 'billing_review'
  at: Date
  state: 'open' | 'acknowledged' | 'resolved'
  revision: number
  trigger?: 'cron' | 'heartbeat' | 'loop' | 'webhook'
  reason?:
    | 'cloud_capacity_unavailable'
    | 'managed_ai_exhausted'
    | 'computer_quota_reached'
    | 'usage_pending'
    | 'workspace_suspended'
    | 'billing_action_required'
    | 'ai_consent_required'
  lastSuccess?: Date
  allocationId?: string
  generation?: number
  operationId?: string
  next?: 'resume_next_run' | 'review_balance' | 'monitor' | 'contact_customer' | 'reconciled'
  updated?: Date
}

export type Notification = Member & {
  _id: string
  joinedAt: Date

  ref: string
  kind: 'inbox' | 'email'
  at: Date
  triggerId?: string
  alertedAt?: Date
  state: 'recorded' | 'queued' | 'sending' | 'failed' | 'sent' | 'cancelled'
  attempt?: string
  claimedAt?: Date
  failure?: 'recipient' | 'refused' | 'uncertain' | 'unconfigured'
} & (
    | { topic?: never; reason: NonNullable<Incident['reason']> }
    | {
        topic: 'ready' | 'retention'
        reason?: never
        allocationId: string
        generation: number
        retentionUntil?: Date
      }
  )

export function adminStore() {
  const d = db()

  return {
    rotations: d.collection<Rotation>('operator_rotation_requests'),
    owners: d.collection<Owner>('operator_identity'),
    sessions: d.collection<OwnerSession>('operator_sessions'),
    attempts: d.collection<{ _id: string; count: number; expires: Date }>('operator_attempts'),
    audit: d.collection<AuditRow>('operator_audit'),
    stops: d.collection<AuditRow>('operator_stop_log'),
    receipts: d.collection<{ _id: string; fingerprint: string; result: ActionResult }>(
      'operator_receipts',
    ),
    policies: d.collection<Policy>('cloud_controls'),
    incidents: d.collection<Incident>('cloud_incidents'),
    notifications: d.collection<Notification>('cloud_routine_notices'),
    drains: d.collection<{ _id: string; at: Date; active: boolean }>('cloud_worker_drains'),
  }
}

export async function prepareControls() {
  const s = adminStore()

  await Promise.all([
    visitors().createIndex({ lastSeenAt: 1 }, { expireAfterSeconds: 30 * 86400 }, {}),
    waitlist().createIndex({ createdAt: 1 }),
    waitlist().createIndex({ 'invitation.expiresAt': 1 }, { sparse: true }),
    waitlist().createIndex({ 'invitation.teamId': 1 }, { unique: true, sparse: true }, {}),
    s.policies.createIndex({ revision: 1 }),
    s.incidents.createIndex({ ref: 1 }, { unique: true }),
    s.incidents.createIndex({ teamId: 1, state: 1, at: -1, ref: -1 }),
    s.incidents.createIndex({ at: -1, ref: -1 }),
    s.incidents.createIndex({ ownerAlert: 1, state: 1, at: 1 }),
    s.incidents.createIndex({ teamId: 1, at: -1, ref: -1 }),
    s.notifications.createIndex({ state: 1, alertedAt: 1 }),
    s.notifications.createIndex({ kind: 1, state: 1, at: 1 }),
    s.notifications.createIndex({ teamId: 1, userId: 1, at: -1 }),
    s.audit.createIndex({ at: -1, _id: -1 }),
    s.audit.createIndex({ caseRef: 1, at: -1 }),
    s.audit.createIndex({ teamId: 1, at: -1 }),
    s.stops.createIndex({ at: -1, _id: -1 }),
    s.stops.createIndex({ caseRef: 1, at: -1 }),
    s.drains.createIndex({ active: 1 }),
  ])
}

export async function preparePrivateStorage() {
  const s = adminStore()

  await Promise.all([
    s.rotations.createIndex({ ref: 1 }, { unique: true }),
    s.rotations.createIndex({ destination: 1, state: 1, requestedAt: 1 }),
    s.owners.createIndex({ userId: 1 }, { unique: true }),
    s.sessions.createIndex({ ref: 1 }, { unique: true }),
    s.sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    s.attempts.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    s.receipts.createIndex({ 'result.id': 1 }),
  ])
}
