import { memo, useCallback, useContext } from 'react'

import { t } from '../../../i18n'
import { normalizeRecallFirstOrder, recallLeadCount } from '../../../lib/agentMessagePartOrder'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { runtimeMessageFileHref } from '../../../lib/runtimeFileLink'
import { MessageResponse } from '../MessageResponse'
import { isPlanProposalToolName } from '../planReference'

import { liveActivityIndices } from './activity'
import { renderCardToolPart } from './cardToolParts'
import { toolAnchorIds } from './chatTarget'
import { ConnectCardContext } from './connectCardContext'
import { DownloadGroups } from './DownloadGroups'
import { MemoryIngestPartView } from './MemoryIngestPartView'
import { MemoryProvenancePartView } from './MemoryProvenancePartView'
import { AssistantMessageActions } from './messageActions'
import { withoutQuestionRows } from './openQuestionParts'
import {
  AssistantReplyChrome,
  CollapsedWorkView,
  PlanBookkeepingPart,
  ThinkingPartView,
} from './partChrome'
import { isHiddenMemoryIngestPart } from './parts'
import { renderPartRange, renderSelectedParts, withApprovalNotice } from './renderPartRange'
import { steeringMessage } from './steering'
import { stoppedTurnCalls, withoutNoResponsePlaceholder } from './stoppedTurn'
import { StoppedTurnEnding } from './StoppedTurnEnding'
import { assistantPartKey, lastVisiblePartIndex, turnWorkSeconds } from './streamText'
import { AssistantPlanPart } from './toolParts'
import { ToolPartView } from './ToolPartView'
import { foldedTurnLayout, turnDisplayParts } from './toolRuns'
import { turnFoldSplitIndex } from './turnFold'
import { TurnInterruptedPartView } from './TurnInterruptedPartView'
import { TurnLinkChips } from './TurnLinkChips'
import { useAgentLinks } from './useAgentLinks'
import { UserMessage } from './UserMessage'

import type { Message, MessageRating } from './model'
import type { Part, TextPart } from './parts'
import type { RenderPartOptions } from './renderPartRange'
import type { ActivePlanCanAct } from './toolParts'
import type { FileTransferGroup } from '../../../types'
import type { AgentProvider } from '../../../types/runtime'
import type { ReactNode } from 'react'

// Historical message identity stays stable across the streaming clock tick.
export const AssistantMessage = memo(
  ({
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
  }) => {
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
    const renderMessagePart = (p: Part, i: number, options?: RenderPartOptions) => {
      const partKey = assistantPartKey(p, i, keyCounts)
      const isStreamingTail = streaming && i === streamingTailIndex && p.type === 'text'

      if (p.type === 'reasoning') {
        return (
          <ThinkingPartView
            key={partKey}
            text={p.text}
            live={streaming && i === orderedParts.length - 1}
          />
        )
      }
      if (p.type === 'text') {
        return (
          <MessageResponse
            key={partKey}
            streaming={isStreamingTail}
            teamId={teamId}
            currentUrl={currentUrl}
            onLinkClick={openMessageLink}
            renderLink={renderAgentLink}
          >
            {p.text}
          </MessageResponse>
        )
      }
      if (p.type === 'memory-ingest') {
        if (isHiddenMemoryIngestPart(p)) return null

        return <MemoryIngestPartView key={partKey} part={p} teamId={teamId} />
      }
      if (p.type === 'memory-provenance') {
        return <MemoryProvenancePartView key={partKey} part={p} teamId={teamId} />
      }
      if (p.type === 'data-steering') {
        return (
          <UserMessage
            key={partKey}
            message={steeringMessage(p.data)}
            teamId={teamId}
            onOpenNgertiinLink={onOpenNgertiinLink}
          />
        )
      }
      if (p.type === 'turn-interrupted') {
        return <TurnInterruptedPartView key={partKey} part={p} />
      }
      // The call must be approved before replacing its controls with a result card.
      if (p.type === 'tool' && p.state === 'approval-requested') {
        return <ToolPartView key={partKey} part={p} now={now} initiallyOpen />
      }
      // Plan bookkeeping only shows a shimmer while in flight; the card reads the stored plan.
      if (p.type === 'tool' && (p.toolName === 'plan_update' || p.toolName === 'plan_get')) {
        return <PlanBookkeepingPart key={partKey} part={p} now={now} />
      }
      // Skill setup output does not render as a tool row.
      if (p.type === 'tool' && p.toolName !== 'skill') {
        const card = renderCardToolPart(p, partKey, {
          teamId,
          onOpen: onOpenNgertiinLink,
          now,
          canAct: isLatestReply && !streaming && canActOnPlans,
          canReply: canReplyToQuestions,
          canApprove: isTeamAdmin && canActOnPlans,
        })

        if (card) return card
        if (isPlanProposalToolName(p.toolName) || p.toolName === 'plan') {
          return (
            <AssistantPlanPart
              key={partKey}
              part={p}
              now={now}
              teamId={teamId}
              streaming={streaming}
              canActOnPlans={canActOnPlans}
              activePlanCanAct={activePlanCanAct}
              onStop={onStop}
              onApprovePlan={onApprovePlan}
              onRejectPlan={onRejectPlan}
            />
          )
        }

        return (
          <ToolPartView key={partKey} part={p} now={now} initiallyOpen={options?.initiallyOpen} />
        )
      }

      return null
    }
    const renderRange = (from: number, to: number) =>
      renderPartRange(displayParts, from, to, renderMessagePart, now)
    const folded = collapseSplit > recallLead
    const { planIndices, foldHasWork } = folded
      ? foldedTurnLayout(displayParts, recallLead, collapseSplit)
      : { planIndices: [], foldHasWork: false }
    const liftedPlans = new Set(planIndices)
    const renderFoldPart = (p: Part, i: number, options?: RenderPartOptions) =>
      liftedPlans.has(i) ? null : renderMessagePart(p, i, options)
    const liveHistory =
      streaming && !activityHistory ? liveActivityIndices(displayParts) : new Set<number>()
    const liveIndices = displayParts.map((_, index) => index).slice(recallLead)
    const livePast = liveIndices.filter((index) => liveHistory.has(index))
    const liveCurrent = liveIndices.filter((index) => !liveHistory.has(index))
    // One keyed list in every state, so a card lifted out of the fold keeps what was typed in it.
    const body: ReactNode[] = renderRange(0, recallLead)

    if (liveHistory.size > 0) {
      body.push(
        <CollapsedWorkView
          key="activity"
          seconds={null}
          label={t('Activity')}
          steps={displayParts.filter((_, index) => liveHistory.has(index))}
          toolCallIds={toolAnchorIds(displayParts.filter((_, index) => liveHistory.has(index)))}
        >
          {() => renderSelectedParts(displayParts, livePast, renderMessagePart, now)}
        </CollapsedWorkView>,
        ...renderSelectedParts(displayParts, liveCurrent, renderMessagePart, now),
      )
    } else {
      if (foldHasWork)
        body.push(
          <CollapsedWorkView
            key="fold"
            seconds={workSeconds}
            steps={displayParts.slice(recallLead, collapseSplit)}
            toolCallIds={toolAnchorIds(displayParts.slice(recallLead, collapseSplit))}
          >
            {() => renderPartRange(displayParts, recallLead, collapseSplit, renderFoldPart, now)}
          </CollapsedWorkView>,
        )
      body.push(...renderRange(folded ? collapseSplit : recallLead, orderedParts.length))
    }
    if (teamId && downloadGroups)
      body.push(<DownloadGroups key="downloads" groups={downloadGroups} teamId={teamId} />)
    // Mid-turn recall belongs beside what the agent learned.
    for (const p of orderedParts)
      if (p.type === 'memory-provenance')
        body.push(
          <MemoryProvenancePartView
            key={`${p.id}:lookedUp`}
            part={p}
            teamId={teamId}
            section="lookedUp"
          />,
        )
    body.push(...planIndices.map((i) => renderMessagePart(displayParts[i], i)))

    const runtime =
      message.metadata?.sender.type === 'agent'
        ? (message.metadata.sender.agentRuntime ?? provider)
        : provider
    const content = (
      <div className="group/message space-y-2">
        {withApprovalNotice(body, orderedParts)}
        {!streaming && (
          <TurnLinkChips parts={orderedParts} teamId={teamId} onOpen={onOpenNgertiinLink} />
        )}
        {stoppedCalls !== null && <StoppedTurnEnding calls={stoppedCalls} />}
        {!streaming && copyableText && (
          <AssistantMessageActions
            text={copyableText}
            createdAt={message.createdAt}
            feedback={message.feedback}
            alwaysVisible={isLatestReply}
            onSelectRating={
              sessionId && onMessageFeedback
                ? (rating) => {
                    onMessageFeedback(sessionId, message.id, rating)
                    if (rating === 'down') onRequestFeedbackComment?.(message.id)
                  }
                : undefined
            }
          />
        )}
      </div>
    )

    return (
      <AssistantReplyChrome
        agentId={sessionId ?? message.id}
        provider={runtime}
        title={agentTitle}
        streaming={streaming}
        at={message.createdAt}
      >
        {content}
      </AssistantReplyChrome>
    )
  },
)
