import { createContext, useContext } from 'react'

import type { WebsiteDevice, WebsiteEntry } from '../../workspace-oauth.ts'

export type Account = {
  id: string
  revision: number
  version: number
  name: string
  maskedUsername: string
}
export type WebsiteCredential = Account & {
  loginUrl: string
  origin: string
  device: string
  deviceId: string
  status: 'enabled' | 'disabled' | 'deleted'
  protected: boolean
  availability: 'ready' | 'locked' | 'offline' | 'missing' | 'unavailable'
  lastUsedAt: string | null
  cleanupPending: boolean
}
export type WebsiteAccess = {
  id: string
  sessionId: string
  bot: string
  work: string
  routine: boolean
  purpose: string
  origin: string
  loginUrl: string
  device: string
  deviceId: string
  revision: number
  createdAt: string
  expiresAt: string
  available: boolean
  status: 'pending' | 'approved' | 'executing'
  stopping: boolean
  accounts: Account[]
  selectedId?: string
}
export type RequestList = { enabled: boolean; requests: WebsiteAccess[] }
export type Answer =
  { action: 'approve'; account: Account } | { action: 'deny' | 'manual' | 'cancel' }
type PrivateAccess = {
  userId: string
  teamId: string
  device: WebsiteDevice
  requests: WebsiteAccess[]
  refresh: () => Promise<void>
  sync: () => Promise<void>
  save: (input: WebsiteEntry) => Promise<WebsiteDevice>
  answer: (row: WebsiteAccess, answer: Answer) => Promise<void>
}
export const unsupported: WebsiteDevice = { state: 'unsupported' }
export const empty: WebsiteAccess[] = []
export const Context = createContext<PrivateAccess | null>(null)

export function usePrivateAccess(teamId?: string) {
  const scope = useContext(Context)

  return scope && (!teamId || teamId === scope.teamId) ? scope : null
}
