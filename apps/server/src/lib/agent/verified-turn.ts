import { getTeamMembership } from '@/lib/identity'

import { getConversationBySessionId } from './db'
import { proactiveRoutineFilter } from './proactive'
import { activeRunForSession } from './run-admission'
import { agentTriggers } from './trigger-db'

import type { ConversationPreviewContext } from './db/shared'
import type { HeartbeatScope } from './routine-heartbeat'
import type { PreviewTurnBinding } from '@/lib/claude-code-preview/mcp-token'

export function boundTurnStream(context?: ConversationPreviewContext, turn?: PreviewTurnBinding) {
  if (!turn || !context?.activeTurnKey || context.activeTurnKey !== turn.key) return
  if ((context.activeTurnInitialStreamId ?? context.activeTurnStreamId) !== turn.streamId) return

  return context.activeTurnStreamId
}

/**
 * A tool call can arrive on any replica. Only a positive match between the
 * stored turn and the live run establishes that it is safe to publish.
 */
export async function verifiedTurn(
  scope: HeartbeatScope,
  streamId: string | undefined,
  actorId = scope.ownerId,
  turnKey?: string,
) {
  if (!streamId || !turnKey) return null
  const { teamId, sessionId, ownerId } = scope
  const [conversation, run, membership] = await Promise.all([
    getConversationBySessionId(sessionId),
    activeRunForSession(ownerId, sessionId),
    getTeamMembership(actorId, teamId),
  ])
  const context = conversation?.claudeCodePreviewContext

  if (
    !membership ||
    conversation?.teamId !== teamId ||
    conversation.userId !== ownerId ||
    conversation.archivedAt ||
    !context?.activeTurnKey ||
    !context.activeTurnKind ||
    turnKey !== context.activeTurnKey ||
    !run ||
    run.actorUserId !== actorId ||
    streamId !== run.streamId ||
    context.activeTurnStreamId !== streamId ||
    (actorId !== ownerId && !(await getTeamMembership(ownerId, teamId)))
  )
    return null

  const kind = context.activeTurnKind
  const sourceStreamId = context.proactiveSourceStreamId ?? streamId

  if (kind === 'ordinary' && context.proactiveSourceStreamId) return null
  if (kind === 'proactive' && (actorId !== ownerId || !conversation.avatar || conversation.kind))
    return null
  const trigger = await agentTriggers().findOne(
    {
      ...proactiveRoutineFilter(teamId, ownerId, sessionId),
      'heartbeatRun.streamId': sourceStreamId,
    },
    { projection: { enabled: 1, proactive: 1 } },
  )

  if (trigger && (kind !== 'proactive' || !trigger.enabled || !trigger.proactive)) return null
  if (!trigger) {
    const { workspaceGoals } = await import('./workspace-goal-context')
    const goal = await workspaceGoals().findOne(
      {
        teamId,
        ownerId,
        sessionId,
        startedBy: 'bot',
        'inFlight.streamId': sourceStreamId,
      },
      { projection: { state: 1 } },
    )

    if (kind === 'proactive' ? goal?.state !== 'active' : Boolean(goal)) return null
  }

  return {
    kind,
    sourceStreamId,
  }
}
