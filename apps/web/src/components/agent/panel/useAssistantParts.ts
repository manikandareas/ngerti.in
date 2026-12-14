import { useCallback, useContext } from 'react'
import { normalizeRecallFirstOrder, recallLeadCount } from '../../../lib/agentMessagePartOrder'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { runtimeMessageFileHref } from '../../../lib/runtimeFileLink'
import { ConnectCardContext } from './connectCardContext'
import { withoutQuestionRows } from './openQuestionParts'
import { stoppedTurnCalls, withoutNoResponsePlaceholder } from './stoppedTurn'
import { lastVisiblePartIndex, turnWorkSeconds } from './streamText'
import { turnDisplayParts } from './toolRuns'
import { turnFoldSplitIndex } from './turnFold'
import { useAgentLinks } from './useAgentLinks'
import type { Message, MessageRating } from './model'
import type { TextPart } from './parts'
import type { ActivePlanCanAct } from './toolParts'
import type { FileTransferGroup } from '../../../types'
import type { AgentProvider } from '../../../types/runtime'

export function useAssistantParts({
  message,
  provider,
  agentTitle,
  teamId,
  sessionId,
  currentUrl,
  streaming,
  now,
  downloadGroups,
  prevCreatedAt,
  isLatestReply = false,
  onStop,
  onApprovePlan,
  onRejectPlan,
  activePlanCanAct,
  canActOnPlans = false,
  canReplyToQuestions = false,
  isTeamAdmin = false,
  onOpenNgertiinLink,
  onMessageFeedback,
  onRequestFeedbackComment,
  activityHistory = false,
}: {
  message: Message
  provider?: AgentProvider
  agentTitle?: string
  activityHistory?: boolean
  teamId?: string
  sessionId?: string
  currentUrl?: string
  streaming: boolean
  now: number
  /** Files this turn pushed for download (live from the store, see useTransferDownloads). */
  downloadGroups?: FileTransferGroup[]
  /** Preceding message's persisted time — the turn's start, for the fold duration. */
  prevCreatedAt?: number
  /** This is the conversation's last message (no newer user turn) — the
   *  action row stays visible without hover. */
  isLatestReply?: boolean
  /** Viewer is a team administrator — gates approving permission-grant proposals. */
  isTeamAdmin?: boolean
  /** Tab is idle (not streaming, not read-only) — any `proposed` plan card in
   *  the transcript can be approved/rejected, not only the latest. */
  canActOnPlans?: boolean
  /** Viewer may answer questions; replies can queue while the runtime is busy or offline. */
  canReplyToQuestions?: boolean
  onStop?: () => void
  onApprovePlan?: (planId: string) => void
  onRejectPlan?: (planId: string, reason: string, mode: 'revise' | 'delete') => void
  activePlanCanAct?: ActivePlanCanAct | null
  onOpenNgertiinLink?: (href: string, beside?: boolean) => boolean
  onMessageFeedback?: (
    sessionId: string,
    messageId: string,
    rating: MessageRating | null,
    comment?: string,
  ) => void
  onRequestFeedbackComment?: (messageId: string) => void
}) {
  const openCodeLink = useCodeHost()?.openLink
  const openMessageLink = useCallback(
    (href: string, beside: boolean) =>
      openCodeLink?.(href) ||
      (onOpenNgertiinLink?.(
        beside
          ? href
          : runtimeMessageFileHref(href, teamId, sessionId, streaming ? undefined : message.id),
        beside,
      ) ??
        false),
    [openCodeLink, onOpenNgertiinLink, teamId, sessionId, streaming, message.id],
  )
  const renderAgentLink = useAgentLinks(teamId, onOpenNgertiinLink)
  const normalizedParts = normalizeRecallFirstOrder(message.parts)
  const orderedParts = withoutNoResponsePlaceholder(normalizedParts)
  const stoppedCalls = streaming ? null : stoppedTurnCalls(orderedParts, message.stoppedByUser)
  const recallLead = recallLeadCount(orderedParts)
  const streamingTailIndex = streaming ? lastVisiblePartIndex(orderedParts) : -1
  const open = useContext(ConnectCardContext)?.openQuestions
  const displayParts = withoutQuestionRows(turnDisplayParts(orderedParts, streaming), open)
  const keyCounts: Record<string, number> = {}
  // Copy the answer text, including narration kept in the activity log.
  const copyableText = orderedParts
    .filter((p): p is TextPart => p.type === 'text')
    .map((p) => p.text)
    .join('\n\n')
    .trim()
  // Fold boundary for a finished turn (see turnFoldSplitIndex).
  const collapseSplit = activityHistory
    ? -1
    : turnFoldSplitIndex(orderedParts, {
        streaming,
        endedWithoutAnswer: message.stoppedByUser === true || orderedParts !== normalizedParts,
      })
  const workSeconds =
    collapseSplit > 0
      ? (turnWorkSeconds(orderedParts) ??
        (typeof message.createdAt === 'number' &&
        typeof prevCreatedAt === 'number' &&
        message.createdAt > prevCreatedAt
          ? Math.round((message.createdAt - prevCreatedAt) / 1000)
          : null))
      : null

  return {
    message,
    provider,
    agentTitle,
    teamId,
    sessionId,
    currentUrl,
    streaming,
    now,
    downloadGroups,
    isLatestReply,
    onStop,
    onApprovePlan,
    onRejectPlan,
    activePlanCanAct,
    canActOnPlans,
    canReplyToQuestions,
    isTeamAdmin,
    onOpenNgertiinLink,
    onMessageFeedback,
    onRequestFeedbackComment,
    activityHistory,
    openMessageLink,
    renderAgentLink,
    orderedParts,
    stoppedCalls,
    recallLead,
    streamingTailIndex,
    displayParts,
    keyCounts,
    copyableText,
    collapseSplit,
    workSeconds,
  }
}
