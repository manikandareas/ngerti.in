import { isPrivateDestination } from '@/lib/agent/chief-store'
import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { queuedAnswers } from '@/lib/agent/pending-queue'
import { getTeamMembership } from '@/lib/identity'

import { simpleQuestion } from './decision'
import { pushDeviceStore } from './devices'

import type { AnswerGrant, DecisionScope } from './answers'
import type { AgentConversation } from '@/lib/agent/db'

export type CurrentDecision = {
  source: AgentConversation
  actionable: boolean
  expected?: NonNullable<AnswerGrant['expected']>
  expiresAt?: number
}

/** Watching grants no authority. A channel watch cannot authorize a different Bot or audience. */
export async function watchedSource(scope: DecisionScope) {
  const { userId, teamId, sessionId, channelId } = scope
  if (!teamId || !(await getTeamMembership(userId, teamId))) return null
  const source = await getReadableConversation(sessionId, userId, teamId)
  if (
    !source ||
    source.userId !== userId ||
    source.teamId !== teamId ||
    source.archivedAt ||
    source.memberArchivedAt?.[userId] ||
    source.kind === 'channel' ||
    source.external
  )
    return null
  if (channelId) {
    const channel = await getReadableConversation(channelId, userId, teamId)
    if (
      !source.avatar ||
      !isPrivateDestination(channel, { ownerId: userId, teamId }, sessionId) ||
      channel.memberArchivedAt?.[userId] ||
      !channel.watcherIds?.includes(userId)
    )
      return null
  } else if (!source.watcherIds?.includes(userId)) return null
  return source
}

/** Used before issuing a button and again at redemption, including the original request version. */
export async function currentDecision(scope: DecisionScope): Promise<CurrentDecision | null> {
  const source = await watchedSource(scope)
  if (!source || !(await canReplyIn(source, scope.userId))) return null
  const { sessionId, userId, id, channelId } = scope
  if (scope.kind === 'permission') {
    const context = source.claudeCodePreviewContext
    if (
      context?.activeChannelId !== channelId ||
      context?.sharedChannel ||
      (channelId && (!context?.activeTurnKey || context.activeTurnKind !== 'ordinary'))
    )
      return null
    const { pendingPermissions } = await import('@/routes/agent/permissions')
    const wait = (await pendingPermissions(userId, sessionId)).find((p) => p.waitId === id)
    if (!wait) return null
    return {
      source,
      expiresAt: Date.parse(wait.expiresAt),
      actionable: !wait.truncated && !!wait.command,
    }
  }

  const request = source.inputRequests?.find((q) => q.id === id)
  if (
    !request ||
    request.channelId !== channelId ||
    request.status !== 'open' ||
    (request.snoozedUntil && request.snoozedUntil.getTime() > Date.now()) ||
    (await queuedAnswers(userId, sessionId)).has(id)
  )
    return null
  if (
    request.category === 'preference' &&
    (source.botOnboarding === 'pending' || source.botOnboarding === 'active')
  )
    return null
  return {
    source,
    actionable: simpleQuestion(request, Date.now()),
    expected: {
      category: request.category,
      version: (request.updatedAt ?? request.askedAt).toISOString(),
    },
  }
}

/** Every re-registration after sign-out or opt-out has a different binding. */
export async function registeredForAnswers(grant: AnswerGrant) {
  const devices = await pushDeviceStore.listForUser(grant.userId)
  return devices.some(
    (d) =>
      d.lockScreenAnswers === true &&
      d.deviceId === grant.deviceId &&
      !!d.authSessionId &&
      d.authSessionId === grant.authSessionId &&
      !!d.registrationId &&
      d.registrationId === grant.registrationId,
  )
}
