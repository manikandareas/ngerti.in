import { ObjectId } from 'mongodb'

import { getConversationBySessionId } from '@/lib/agent/db'
import { agentRuns } from '@/lib/agent/run-activity'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { answerTurnId } from '@/lib/agent/work-prompts'
import { getTeamMembership } from '@/lib/identity'
import { userSessions } from '@/lib/identity/sessions'

import { hash } from './store'

import type { Access, Owner } from './store'
import type { AgentConversation } from '@/lib/agent/db'

export const continuationId = (row: Access) => answerTurnId(row.sessionId, row._id)

export function executionBinding(conversation: AgentConversation) {
  return hash(
    JSON.stringify([
      conversation.agentRuntime,
      conversation.providerConnectionId,
      conversation.projectHistory?.operationId,
      conversation.projectRecoveryId,
      conversation.delegation?.requestId,
      conversation.projectAssignment?.assignmentId,
    ]),
  )
}

// A session identifier is not a bearer token. Even so, keep only its digest
// in vault records. A logout or remote session revocation breaks the binding.
export async function activeDeviceSession(row: Access) {
  const active = userSessions().find(
    { userId: row.userId, expiresAt: { $gt: new Date() } },
    { projection: { _id: 1 } },
  )

  for await (const session of active) {
    if (hash(session._id.toHexString()) === row.deviceSession) return true
  }

  return false
}

export const ownerOf = (row: Access): Owner => ({ userId: row.userId, teamId: row.teamId })

export function runStopping(row: Access) {
  return agentRuns.get(`${row.userId}:${row.runId}`)?.abortController.signal.aborted
}

export async function currentWork(row: Access) {
  if (runStopping(row)) return
  const [conversation, membership, live] = await Promise.all([
    getConversationBySessionId(row.sessionId),
    getTeamMembership(row.userId, row.teamId),
    activeDeviceSession(row),
  ])

  if (
    !live ||
    !membership ||
    !conversation ||
    conversation.kind ||
    conversation.archivedAt ||
    conversation.teamId !== row.teamId ||
    conversation.userId !== row.userId ||
    conversation.runtimeId !== row.runtimeId ||
    conversation.delegation?.cancelledAt ||
    conversation.runtimeMigration ||
    conversation.workspace?.state === 'cancelled' ||
    conversation.workspace?.state === 'failed' ||
    conversation.taskReport?.status === 'done' ||
    conversation.taskReport?.status === 'failed' ||
    executionBinding(conversation) !== row.binding ||
    conversation.projectOrganization?.settledAt ||
    (conversation.avatar
      ? conversation.sessionId
      : (conversation.parentSessionId ?? conversation.sessionId)) !== row.botId
  )
    return
  if (row.routine) {
    const trigger = await agentTriggers().findOne({
      ...ownerOf(row),
      _id: new ObjectId(row.routine.id),
      enabled: true,
    })

    if (
      !trigger ||
      trigger.executionAuthorizationStatus === 'invalid' ||
      (trigger.configRevision ?? 0) !== row.routine.revision ||
      (trigger.targetSessionId && trigger.targetSessionId !== row.sessionId) ||
      (trigger.expiresAt && trigger.expiresAt <= new Date())
    )
      return
  }

  return conversation
}
