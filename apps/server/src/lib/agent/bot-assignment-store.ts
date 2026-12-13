import { db } from '@/lib/db'
import type { AssignmentWorkspace } from './projects/delegation-workspace'
import type { TaskStatus } from './task-reports'

export type BotAssignment = {
  _id: string
  userId: string
  teamId: string
  coordinatorBotId: string
  workerBotId: string
  taskSessionId?: string
  workspace?: AssignmentWorkspace
  requestId: string
  requestingMessageId?: string
  instruction: string
  completionCriteria: string[]
  originChannelIds?: string[]
  status: 'queued' | 'cancelled' | TaskStatus
  dispatchedAt?: Date
  dispatchError?: string
  dispatchLease?: Date
  report?: { at: Date; summary: string }
  createdAt: Date
  updatedAt: Date
}

export const botAssignments = () => db().collection<BotAssignment>('agent_bot_assignments')
export const messageId = (id: string) => `bot-assignment-${id}`

export function view({
  _id,
  workerBotId,
  taskSessionId,
  coordinatorBotId,
  status,
  dispatchedAt,
  dispatchError,
  completionCriteria,
  report,
  updatedAt,
}: BotAssignment) {
  return {
    assignmentId: _id,
    workerBotId,
    ...(taskSessionId ? { taskSessionId } : {}),
    coordinatorBotId,
    status,
    dispatchedAt,
    dispatchError,
    completionCriteria,
    report,
    updatedAt,
  }
}
