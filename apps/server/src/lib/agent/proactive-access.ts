import { ObjectId } from 'mongodb'

import { getTeamMembership } from '@/lib/identity/teams'

import { listOpenInputRequests } from './db/pending-decision'
import { agentConversations } from './db/shared'
import { queuedAnswers } from './pending-queue'
import { proactiveRoutineFilter } from './proactive'
import { proactiveWatches } from './proactive-watches'
import { agentTriggers } from './trigger-db'

import type { Audience } from './chief-store'
import type { SourceReference, StoredReport } from './proactive-store'
import type { ClientSession } from 'mongodb'

export async function waitingOnYou(scope: Audience, sessionId: string, now = new Date()) {
  if (
    !(await agentConversations().findOne(
      {
        sessionId,
        teamId: scope.teamId,
        userId: scope.ownerId,
        archivedAt: { $exists: false },
        kind: { $exists: false },
      },
      { projection: { _id: 1 } },
    ))
  )
    return []
  const answers = new Set((await queuedAnswers(scope.ownerId, sessionId)).keys())
  const requests = await listOpenInputRequests(sessionId, scope.ownerId, answers)

  return requests
    .filter(
      (request) =>
        request.status === 'open' &&
        now.getTime() - request.askedAt.getTime() >= 86_400_000 &&
        (!request.snoozedUntil || request.snoozedUntil <= now),
    )
    .map((request) => ({
      id: request.id,
      askedAt: request.askedAt,
      private: Boolean(
        request.fields ||
        request.credentials ||
        request.secretName ||
        request.category === 'credential',
      ),
      title:
        request.fields ||
        request.credentials ||
        request.secretName ||
        request.category === 'credential'
          ? 'A private request needs your input'
          : request.question.slice(0, 140),
    }))
}

/** References stay on the server. Re-resolve each contributing fact even for merged findings. */
export async function canUseSignal(
  scope: Audience,
  botId: string,
  signal: NonNullable<SourceReference['signals']>[number],
) {
  const { ref, accountRef } = signal
  const { teamId, ownerId } = scope

  if (!ref) return false
  switch (ref.type) {
    case 'card': {
      const { workspaceBoard, requireBoard } = await import('./workspace-board-store')
      const card = await workspaceBoard().findOne({
        _id: ref.id,
        teamId,
        assignee_agent_id: botId,
        archivedAt: { $eq: null },
      })

      if (!card || (ref.boardId && ref.boardId !== card.boardId)) return false
      try {
        return Boolean(await requireBoard({ teamId, ownerId }, card.boardId))
      } catch (error) {
        if ([403, 404].includes((error as { status: number }).status)) return false
        throw error
      }
    }
    case 'email':
    case 'event': {
      if (!accountRef) return false
      const { mailSignalsEnabled, composioAccounts, receivingBot } =
        await import('../proactive-mail')

      if (!mailSignalsEnabled()) return false
      const accounts = await composioAccounts({
        teamId,
        toolkit: ref.type === 'email' ? 'gmail' : 'googlecalendar',
        accountId: accountRef.accountId,
      })
      const account = accounts.find(
        (a) => a._id.toHexString() === accountRef.id && a.source === accountRef.source,
      )

      if (!account) return false
      const receiver = await receivingBot(account)

      return receiver?.bot.sessionId === botId && receiver.bot.userId === ownerId
    }
    case 'connection': {
      const { connections } = await import('@/lib/composio-connectors')

      return (
        ObjectId.isValid(ref.id) &&
        Boolean(
          await connections().findOne({
            _id: new ObjectId(ref.id),
            teamId,
            status: 'pending',
            userId: ownerId,
          }),
        )
      )
    }
    case 'trigger':
      return (
        ObjectId.isValid(ref.id) &&
        Boolean(
          await agentTriggers().findOne({ _id: new ObjectId(ref.id), teamId, userId: ownerId }),
        )
      )
    case 'goal': {
      const { workspaceGoals } = await import('./workspace-goals')

      return Boolean(await workspaceGoals().findOne({ _id: ref.id, teamId, ownerId }))
    }
    case 'channel': {
      const { getReadableConversation } = await import('./db/conversations')
      const channel = await getReadableConversation(ref.id, ownerId, teamId)

      return (
        channel !== null && !channel.archivedAt && Boolean(channel.agentSessionIds?.includes(botId))
      )
    }
    case 'assignment':
      return false
  }
}

export async function reportSource(row: StoredReport, now: Date, session?: ClientSession) {
  const { teamId, ownerId, sourceBotId: sessionId, refs } = row

  if (!(await getTeamMembership(ownerId, teamId, session))) return null
  const bot = await agentConversations().findOne(
    {
      sessionId,
      teamId,
      userId: ownerId,
      archivedAt: { $exists: false },
      kind: { $exists: false },
      avatar: { $exists: true },
      parentSessionId: { $exists: false },
    },
    { session, projection: { title: 1, sessionId: 1, avatar: 1, metadata: 1 } },
  )

  if (!bot?.avatar) return null
  if (
    refs.triggerId &&
    (!ObjectId.isValid(refs.triggerId) ||
      !(await agentTriggers().findOne(
        {
          _id: new ObjectId(refs.triggerId),
          ...proactiveRoutineFilter(teamId, ownerId, sessionId),
          ...(row.kind === 'finding' || row.kind === 'legacy' ? { enabled: true } : {}),
        },
        { session, projection: { _id: 1 } },
      )))
  )
    return null
  if (refs.goalId) {
    const { workspaceGoals } = await import('./workspace-goals')

    if (
      !(await workspaceGoals().findOne(
        { _id: refs.goalId, teamId, ownerId, sessionId, startedBy: 'bot' },
        { session },
      ))
    )
      return null
  }
  if (
    refs.watchId &&
    (!ObjectId.isValid(refs.watchId) ||
      !(await proactiveWatches().findOne(
        {
          _id: new ObjectId(refs.watchId),
          teamId,
          ownerId,
          botSessionId: sessionId,
          expiresAt: { $gt: now },
        },
        { session },
      )))
  )
    return null
  if (refs.questionId) {
    const source = refs.questionSessionId ?? sessionId

    if (
      source !== sessionId &&
      !(await agentConversations().findOne(
        {
          sessionId: source,
          teamId,
          userId: ownerId,
          parentSessionId: sessionId,
        },
        { session, projection: { _id: 1 } },
      ))
    )
      return null
    if (!(await waitingOnYou(row, source, now)).some((q) => q.id === refs.questionId)) return null
  }
  for (const ref of refs.signals ?? []) if (!(await canUseSignal(row, sessionId, ref))) return null

  return bot
}
