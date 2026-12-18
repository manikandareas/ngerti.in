import { createHash, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { ClientSession } from 'mongodb'

export type Owner = { userId: string; teamId: string }
export type Item = { id: string; version: number; slot: string }
export type Device = Owner & {
  _id: string
  lastSeen: Date
  sessionTag: string
  state: 'ready' | 'locked' | 'unavailable'
  portal?: { loginUrl: string; document: string }
}
export type Credential = Owner & {
  _id: string
  deviceId: string
  name: string
  loginUrl: string
  origin: string
  maskedUsername: string
  revision: number
  version: number
  slot: string
  status: 'staged' | 'enabled' | 'disabled' | 'deleted'
  createdAt: Date
  updatedAt: Date
  lastUsedAt?: Date
  deletedAt?: Date
  missing?: boolean
  pending?: {
    slot: string
    expiresAt: Date
    name: string
    loginUrl: string
    maskedUsername: string
  }
  cleanup: Item[]
}
export type Report = { year: number; month: number; presentDays: number; absentDays: number }
export type Outcome = 'completed' | 'failed' | 'unknown' | 'verification_required'
export type Status =
  'pending' | 'approved' | 'executing' | 'denied' | 'cancelled' | 'expired' | 'manual' | Outcome
export type Access = Owner & {
  _id: string
  sessionId: string
  privateChatId?: string
  botId: string
  runId: string
  workId: string
  runtimeId?: string
  routine?: { id: string; occurrence: string; revision: number }
  deviceId: string
  deviceSession: string
  binding: string
  contextId: string
  document: string
  origin: string
  purpose: string
  status: Status
  revision: number
  createdAt: Date
  expiresAt: Date
  selected?: Item & { revision: number }
  decidedAt?: Date
  decidedBy?: string
  operationId?: string
  startedAt?: Date
  stopRequestedAt?: Date
  finishedAt?: Date
  report?: Report
  wakeAfter?: Date
  resumedAt?: Date
  reconciledAt?: Date
  receiptAt?: Date
  overlapKey?: string
}

export const credentials = () => db().collection<Credential>('website_credentials')
export const devices = () => db().collection<Device>('website_credential_devices')
export const requests = () => db().collection<Access>('credential_access_requests')
type Action =
  | 'created'
  | 'updated'
  | 'disabled'
  | 'enabled'
  | 'deleted'
  | 'removed'
  | 'requested'
  | 'approved'
  | 'denied'
  | 'expired'
  | 'cancelled'
  | 'stop_requested'
  | 'started'
  | Outcome
  | 'manual'
  | 'reconciled'
type Event = Owner & {
  _id: string
  action: Action
  at: Date
  credentialId?: string
  requestId?: string
  operationId?: string
  botId?: string
  workId?: string
}
export const activity = () => db().collection<Event>('website_credential_activity')

export async function setupWebsiteCredentialIndexes() {
  await credentials().createIndex({ userId: 1, teamId: 1, deviceId: 1, origin: 1, status: 1 })
  await credentials().createIndex({ 'pending.expiresAt': 1 }, { sparse: true })
  await devices().createIndex({ userId: 1, teamId: 1, lastSeen: -1 })
  await activity().createIndex({ userId: 1, teamId: 1, at: -1 })
  await activity().createIndex({ userId: 1, teamId: 1, credentialId: 1, at: -1 })
  await requests().createIndex({ userId: 1, teamId: 1, status: 1, expiresAt: 1 })
  await requests().createIndex({ status: 1, expiresAt: 1 })
  await requests().createIndex({ deviceId: 1, status: 1, startedAt: 1 })
  await requests().createIndex({ userId: 1, runId: 1 })
  await requests().createIndex({ userId: 1, teamId: 1, sessionId: 1, workId: 1 }, { unique: true })
  await requests().createIndex({ operationId: 1 }, { unique: true, sparse: true })
  await requests().createIndex({ overlapKey: 1 }, { unique: true, sparse: true })
  await requests().createIndex({ wakeAfter: 1 }, { sparse: true })
}

export function event(
  session: ClientSession,
  owner: Owner,
  action: Action,
  credentialId?: string,
  access?: Access,
) {
  // Only allowlisted correlation fields. Never copy request bodies, purpose, URLs, or native replies.
  return activity().insertOne(
    {
      _id: randomUUID(),
      userId: owner.userId,
      teamId: owner.teamId,
      action,
      at: new Date(),
      ...(credentialId ? { credentialId } : {}),
      ...(access
        ? {
            requestId: access._id,
            botId: access.botId,
            workId: access.workId,
            ...(access.operationId ? { operationId: access.operationId } : {}),
          }
        : {}),
    },
    { session },
  )
}

export function unavailable(): never {
  throw new AppError(
    409,
    'website_login_unavailable',
    'This sign-in is no longer available. Refresh and try again.',
  )
}

export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const onlineSince = () => new Date(Date.now() - 45_000)
export const deviceLabel = (deviceId: string) => `Mac · ${deviceId.slice(0, 6).toUpperCase()}`
export const item = (row: Credential): Item => ({
  id: row._id,
  version: row.version,
  slot: row.slot,
})

export function sanitizeLoginUrl(value: string) {
  try {
    const url = new URL(value)

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hostname.endsWith('.') ||
      /[\\\p{Cc}\p{Cf}]/u.test(value)
    )
      throw new Error('Invalid website address.')

    return url.origin + url.pathname
  } catch {
    throw new AppError(
      400,
      'invalid_website',
      'Enter an HTTPS website address without account information.',
    )
  }
}

// A deployment must opt into the narrow native report adapter. Shared browser tabs never qualify.
export function reportUrl() {
  const raw = process.env.NGERTIIN_PROTECTED_REPORT_URL

  if (!raw || process.env.NODE_ENV !== 'development') return
  try {
    const login = sanitizeLoginUrl(raw)

    if (raw === login && new URL(login).pathname === '/login') return login
  } catch {
    /* Invalid configuration leaves manual sign-in available. */
  }
}

export function portalMatches(device: Device | null | undefined, access: Access) {
  const url = reportUrl()

  return (
    url !== undefined &&
    device?._id === access.deviceId &&
    device.sessionTag === access.deviceSession &&
    device.state === 'ready' &&
    device.lastSeen >= onlineSince() &&
    device.portal?.loginUrl === url &&
    device.portal.document === access.document &&
    new URL(url).origin === access.origin
  )
}
