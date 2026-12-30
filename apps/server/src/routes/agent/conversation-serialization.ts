import { currentBotInstructions } from '@/lib/agent/bot-starters'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { withCostUsd } from '@/lib/agent/model-pricing'
import { waitingNote } from '@/lib/agent/waiting-answers'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTokenUsageSummary } from '@/lib/agent/token-usage'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'

export function serializeConversationDoc(
  conversation: Record<string, unknown>,
  answering?: ReadonlySet<string>,
) {
  const {
    _id,
    dismissedResourceKeys: _dismissedResourceKeys,
    runtimeOperation: _runtimeOperation,
    projectRetitle: _projectRetitle,
    workspaceHistory: _workspaceHistory,
    workspacePreparation: _workspacePreparation,
    projectSettlementActions: _projectSettlementActions,
    projectFork,
    delegation,
    workUpdatedAt: _workAt,
    workStop: _workStop,
    botCreation: _botCreation,
    chiefRevision: _chiefRevision,
    chiefIdentityId: _chiefIdentityId,
    chiefDestination: _chiefDestination,
    chiefPrivate: _chiefPrivate,
    responsibilityRevision: _responsibilityRevision,
    claudeCodePreviewContext: _previewContext,
    previousRuntimeUrls: _previousRuntimeUrls,
    // Raw ids; the detail route sends them rendered (conversation-timeline.ts).
    timelineEvents: _timelineEvents,
    // Sent per viewer as `watching` (conversation-view.ts).
    watcherIds: _watcherIds,
    // Delivery bookkeeping, not a read receipt.
    agentNotifiedIndex: _agentNotifiedIndex,
    // Sent per viewer as `archivedAt` (conversation-view.ts).
    memberArchivedAt: _memberArchivedAt,
    // Sent as the open requests only. pendingDecision is the field documents
    // kept before inputRequests; it is no longer read or sent.
    pendingDecision: _pendingDecision,
    inputRequests: _inputRequests,
    // Sent as the line each answered card shows, never the answer it holds.
    waitingAnswers,
    ...rest
  } = conversation

  if (!_chiefPrivate || !_chiefRevision || conversation.archivedAt) delete rest.isChiefOfStaff
  if (rest.avatar && typeof rest.instructions === 'string')
    rest.instructions = currentBotInstructions(rest.instructions)
  if (delegation && typeof delegation === 'object') {
    const {
      pendingPrompt: _pending,
      acknowledgement: _acknowledgement,
      workspaceKey: _workspaceKey,
      cancelledAt: _cancelled,
      dispatchAcceptedAt: _accepted,
      dispatchStatus: _status,
      ...visible
    } = delegation as NonNullable<AgentConversation['delegation']>

    rest.delegation = visible.flow ? { flow: true } : visible
  }
  if (projectFork && typeof projectFork === 'object') {
    const {
      requestHash: _hash,
      throughIndex: _through,
      ...visible
    } = projectFork as NonNullable<AgentConversation['projectFork']>

    rest.projectFork = visible
  }
  const open = openInputRequests(conversation, answering)

  if (open.length > 0)
    rest.inputRequests = open.map(({ skillSource: _source, ...request }) => request)
  if (Array.isArray(waitingAnswers) && waitingAnswers.length > 0)
    rest.waitingAnswers = (waitingAnswers as WaitingAnswer[]).map((waiting) => ({
      requestId: waiting.requestId,
      note: waitingNote(waiting, (conversation.runtimeLabel as string | undefined) || 'the agent'),
    }))

  if (rest.tokenUsage && typeof rest.tokenUsage === 'object') {
    rest.tokenUsage = withCostUsd(rest.tokenUsage as AgentTokenUsageSummary)
  }

  return rest
}
