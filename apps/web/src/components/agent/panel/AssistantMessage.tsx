import { memo } from 'react'
import { t } from '../../../i18n'
import { MessageResponse } from '../MessageResponse'
import { isPlanProposalToolName } from '../planReference'
import { liveActivityIndices } from './activity'
import { renderCardToolPart } from './cardToolParts'
import { toolAnchorIds } from './chatTarget'
import { DownloadGroups } from './DownloadGroups'
import { MemoryIngestPartView } from './MemoryIngestPartView'
import { MemoryProvenancePartView } from './MemoryProvenancePartView'
import { AssistantMessageActions } from './messageActions'
import {
  AssistantReplyChrome,
  CollapsedWorkView,
  PlanBookkeepingPart,
  ThinkingPartView,
} from './partChrome'
import { isHiddenMemoryIngestPart } from './parts'
import { renderPartRange, renderSelectedParts, withApprovalNotice } from './renderPartRange'
import { steeringMessage } from './steering'
import { StoppedTurnEnding } from './StoppedTurnEnding'
import { assistantPartKey } from './streamText'
import { AssistantPlanPart } from './toolParts'
import { ToolPartView } from './ToolPartView'
import { foldedTurnLayout } from './toolRuns'
import { TurnInterruptedPartView } from './TurnInterruptedPartView'
import { TurnLinkChips } from './TurnLinkChips'
import { UserMessage } from './UserMessage'
import type { Part } from './parts'
import type { RenderPartOptions } from './renderPartRange'
import type { ReactNode } from 'react'

import { useAssistantParts } from './useAssistantParts.ts'

// Historical message identity stays stable across the streaming clock tick.
export const AssistantMessage = memo((props: Parameters<typeof useAssistantParts>[0]) => {
  const reply = useAssistantParts(props)
  const {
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
  } = reply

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
})
