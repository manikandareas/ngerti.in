import type { ConversationInputRequests } from './db/pending-decision'

export type ConversationTaskState = ConversationInputRequests & {
  workUpdatedAt?: Date
  workStop?: { streamId?: string; linkId: string; at: Date; state: 'requested' | 'unconfirmed' | 'stopped' }
  delegation?: {
    requestId: string
    promptHash: string
    ready?: boolean
    workspaceKey?: string
    originId?: string
    originMessageId?: string
    acknowledgement?: string
    reviewCriteria?: string[]
    pendingPrompt?: string
    flow?: true
    inherited?: boolean
    cancelledAt?: Date
    dispatchAcceptedAt?: Date
    dispatchStatus?: 'started' | 'queued'
  }
  projectBot?: { sessionId: string; providerConnectionId?: string }
  projectAssignment?: { assignmentId: string; workerBotId: string }
  /** Channels that supplied the request when this Task was delegated. Context, not posting authority. */
  originChannelIds?: string[]
  taskReport?: {
    id: string
    status: 'working' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'done'
    summary: string
    at: Date
  }
}
