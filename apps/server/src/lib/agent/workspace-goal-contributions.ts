import { byCodeUnit } from './sort-order'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { fileTransferGroups } from '@/models/diagrams'

import { channelIdOf } from './channel-wake'
import { agentMessages, getConversationBySessionId } from './db'
import { goalGroupForBot, groupGoalSource } from './workspace-group-goals'
import { liveGoalTurn, workspaceGoals } from './workspace-goal-context'

import type { GoalScope, WorkspaceGoal } from './workspace-goals'
import type { EvidenceScope } from './workspace-goal-evidence'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export const requestGoalEvidenceInput = z.strictObject({
  goal_id: z.string().uuid(),
  bot_id: z.string().uuid(),
})

export const submitGoalEvidenceInput = z.strictObject({
  goal_id: z.string().uuid(),
  message_id: z.string().uuid(),
  evidence_artifact_ids: z
    .array(z.string().regex(/^[0-9a-f]{24}$/u))
    .min(1)
    .max(10),
})

export type GoalEvidenceRequest = {
  sessionId: string
  ownerId: string
  submission?: { streamId: string; startedAt: Date; evidenceIds: string[]; ready?: true }
}

function unavailable() {
  return new AppError(
    403,
    'goal_evidence_unavailable',
    'This turn cannot contribute evidence to this Group Goal',
  )
}

export async function requestGoalEvidence(
  ctx: PreviewToolContext,
  input: z.infer<typeof requestGoalEvidenceInput>,
) {
  const { scope, streamId, notice } = await liveGoalTurn(ctx)
  const goal = await workspaceGoals().findOne({
    _id: input.goal_id,
    teamId: scope.teamId,
    state: 'active',
    coordinator: { sessionId: scope.sessionId, ownerId: ctx.userId },
  })

  if (!goal || input.bot_id === scope.sessionId || ctx.userId !== scope.ownerId) throw unavailable()
  if (
    goal.inFlight?.streamId !== streamId &&
    (await groupGoalSource(scope.teamId, scope.sessionId, notice))?.group.sessionId !==
      goal.sessionId
  )
    throw unavailable()
  const [group, peer] = await Promise.all([
    goalGroupForBot(scope.teamId, goal.sessionId, scope.sessionId),
    getConversationBySessionId(input.bot_id),
  ])

  if (
    !peer ||
    !group?.agentSessionIds?.includes(peer.sessionId) ||
    peer.archivedAt ||
    peer.teamId !== scope.teamId ||
    !(await getTeamMembership(peer.userId, scope.teamId))
  )
    throw unavailable()
  const binding = { _id: goal._id, generation: goal.generation, state: 'active' as const }
  const result = await workspaceGoals().updateOne(
    { ...binding, 'evidenceRequests.sessionId': { $ne: peer.sessionId } },
    { $push: { evidenceRequests: { sessionId: peer.sessionId, ownerId: peer.userId } } },
  )

  if (
    !result.matchedCount &&
    !(await workspaceGoals().findOne(
      {
        ...binding,
        evidenceRequests: { $elemMatch: { sessionId: peer.sessionId, ownerId: peer.userId } },
      },
      { projection: { _id: 1 } },
    ))
  )
    throw unavailable()

  return { requested: true }
}

export async function submitGoalEvidence(
  ctx: PreviewToolContext,
  input: z.infer<typeof submitGoalEvidenceInput>,
) {
  const { scope, streamId, startedAt, notice } = await liveGoalTurn(ctx)
  const groupId = channelIdOf({ source: notice?.source, metadata: notice })

  if (!groupId || notice?.sender.type !== 'system' || ctx.userId !== scope.ownerId)
    throw unavailable()
  const group = await goalGroupForBot(scope.teamId, groupId, scope.sessionId)

  if (!group) throw unavailable()
  const member = { sessionId: scope.sessionId, ownerId: scope.ownerId }
  const goal = await workspaceGoals().findOne({
    _id: input.goal_id,
    teamId: scope.teamId,
    sessionId: groupId,
    ownerId: group.userId,
    state: 'active',
    coordinator: { $exists: true },
    evidenceRequests: { $elemMatch: member },
  })

  if (!goal) throw unavailable()

  const evidenceIds = [...new Set(input.evidence_artifact_ids)].sort(byCodeUnit)
  const [post, count] = await Promise.all([
    agentMessages().findOne(
      {
        sessionId: groupId,
        userId: group.userId,
        messageId: input.message_id,
        createdAt: { $gte: startedAt },
        'metadata.source': 'agent.thread',
        'metadata.sender.type': 'agent',
        'metadata.sender.id': scope.sessionId,
        'metadata.sourceSessionId': scope.sessionId,
      },
      { projection: { parts: 1 } },
    ),
    fileTransferGroups().countDocuments({
      _id: { $in: evidenceIds.map((id) => new ObjectId(id)) },
      teamId: new ObjectId(scope.teamId),
      sessionId: scope.sessionId,
      userId: scope.ownerId,
      producerStreamId: streamId,
      direction: 'download',
      status: 'ready',
      expiresAt: { $gt: new Date() },
    }),
  ])
  const published = new Set(
    (post?.parts ?? []).flatMap((part) => {
      const file = part as { type?: string; groupId?: string }

      return file.type === 'transfer-download' && file.groupId ? [file.groupId] : []
    }),
  )

  if (count !== evidenceIds.length || evidenceIds.some((id) => !published.has(id)))
    throw new AppError(
      400,
      'invalid_goal_evidence',
      'Publish evidence from this turn in the Group Chat before submitting it',
    )
  const incumbent = goal.evidenceRequests?.find(
    (request) => request.sessionId === scope.sessionId,
  )?.submission

  if (incumbent?.streamId === streamId) {
    if (JSON.stringify(incumbent.evidenceIds) !== JSON.stringify(evidenceIds)) throw unavailable()

    return { submitted: true }
  }
  const result = await workspaceGoals().updateOne(
    {
      _id: goal._id,
      generation: goal.generation,
      state: 'active',
      evidenceRequests: {
        $elemMatch: { ...member, 'submission.streamId': incumbent?.streamId ?? { $exists: false } },
      },
    },
    { $set: { 'evidenceRequests.$.submission': { streamId, startedAt, evidenceIds } } },
  )

  if (!result.matchedCount) throw unavailable()

  return { submitted: true }
}

export async function settleGoalContributions(
  scope: GoalScope,
  streamId: string,
  completed: boolean,
) {
  const request = {
    sessionId: scope.sessionId,
    ownerId: scope.ownerId,
    'submission.streamId': streamId,
    'submission.ready': { $ne: true },
  }
  const match = {
    teamId: scope.teamId,
    state: 'active' as const,
    evidenceRequests: { $elemMatch: request },
  }

  for await (const goal of workspaceGoals().find(match)) {
    const accepted =
      completed &&
      (await goalGroupForBot(scope.teamId, goal.sessionId, scope.sessionId)) &&
      (await getTeamMembership(scope.ownerId, scope.teamId))

    await workspaceGoals().updateOne(
      { ...match, _id: goal._id, generation: goal.generation },
      accepted
        ? { $set: { 'evidenceRequests.$.submission.ready': true, evidenceReadyAt: new Date() } }
        : { $unset: { 'evidenceRequests.$.submission': '' } },
    )
  }
}

export async function contributedEvidence(
  goal: WorkspaceGoal,
  selected: readonly string[],
): Promise<EvidenceScope[]> {
  const sources: EvidenceScope[] = []

  for (const { sessionId, ownerId, submission } of goal.evidenceRequests ?? []) {
    if (!submission?.ready) continue
    const evidenceIds = submission.evidenceIds.filter((id) => selected.includes(id))

    if (
      !evidenceIds.length ||
      !(await goalGroupForBot(goal.teamId, goal.sessionId, sessionId)) ||
      !(await getTeamMembership(ownerId, goal.teamId))
    )
      continue
    sources.push({
      teamId: goal.teamId,
      sessionId,
      actorId: ownerId,
      startedAt: submission.startedAt,
      producerStreamId: submission.streamId,
      evidenceIds,
    })
  }

  return sources
}
