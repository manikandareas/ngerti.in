import { ObjectId } from 'mongodb'
import { config } from '@/config'
import { db } from '@/lib/db'
import type { DirectMcp } from '@/lib/direct-mcp'

export type Connection = {
  _id: ObjectId
  teamId: string
  userId: string
  scope: 'personal' | 'team'
  toolkit: string
  label: string
  logo: string
  accountId: string
  authConfigId: string
  status: 'pending' | 'active'
  custom?: boolean
  directMcp?: DirectMcp
  /** Gmail: the Composio trigger instance that reports new mail for proactive Bots. */
  mailTriggerId?: string
  createdAt: Date
}
export const connections = () => db().collection<Connection>('composio_connections')
export const composioIdentity = (teamId: string, userId: string) => `${teamId}:${userId}`
export function composioEnabled() {
  return Boolean(config.byos.composio.apiKey)
}
