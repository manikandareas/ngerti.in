import { AlarmClock } from 'lucide-react'
import { useMemo } from 'react'
import { t } from '../../../i18n'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { useReportVisibleError } from '../../VisibleErrorReporter'
import {
  useOpenRequestedArtifact,
  usePublishSessionArtifacts,
} from '../artifacts/useSessionArtifacts'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { conversationActivity } from './activity'
import { AssistantMessage } from './AssistantMessage'
import { collapseRepeatedFailures } from './repeatedFailures'
import { DEFERRED_MESSAGE_STYLE } from './status'
import { placeTimelineEvents } from './timelineEvents'
import { useSessionDesktops } from './useSessionDesktops'
import { useTransferDownloads } from './useTransferDownloads'
import type { ConversationProps } from './conversationProps'
import type { Message, Tab } from './model'
import type { RefObject } from 'react'

export function useMessageRows({
  tab,
  scrollRef,
  teamId,
  currentUrl,
  lastMsg,
  now,
  statusLabel,
  sendingFeedback = false,
  hasEarlier,
  captureEarlierAnchor,
  onLoadEarlier,
  onStop,
  onApprovePlan,
  onRejectPlan,
  activePlanCanAct,
  onOpenNgertiinLink,
  onOpenAgentSettings,
  onEditMessage,
  isTeamAdmin,
  onMessageFeedback,
  onRequestFeedbackComment,
}: Pick<
  ConversationProps,
  | 'teamId'
  | 'currentUrl'
  | 'onLoadEarlier'
  | 'onStop'
  | 'onApprovePlan'
  | 'onRejectPlan'
  | 'activePlanCanAct'
  | 'onOpenNgertiinLink'
  | 'onOpenAgentSettings'
  | 'onEditMessage'
  | 'onMessageFeedback'
> & {
  tab: Tab
  scrollRef?: RefObject<HTMLDivElement | null>
  lastMsg: Message | undefined
  now: number
  sendingFeedback?: boolean
  statusLabel: string | null
  hasEarlier: boolean
  captureEarlierAnchor: () => void
  isTeamAdmin: boolean
  onRequestFeedbackComment: (messageId: string) => void
}) {
  useReportVisibleError(tab.error, 'agent_conversation_error')
  useSessionDesktops(tab, teamId)
  usePublishSessionArtifacts(tab.sessionId, tab.messages)
  useOpenRequestedArtifact(tab.sessionId, teamId, onOpenNgertiinLink)
  const downloadsByMessage = useTransferDownloads(tab, teamId, hasEarlier)
  const density = useCodeHost()?.activity
  const workspaceImport = useMemo(() => {
    const workspace = tab.workspace

    if (
      tab.readOnly ||
      tab.foreign ||
      !workspace?.computer ||
      (workspace.state && workspace.state !== 'ready')
    )
      return undefined

    return {
      sessionId: tab.sessionId,
      workspace: {
        path: workspace.path,
        computer: workspace.computer,
        workspaceId: workspace.workspaceId,
      },
    }
  }, [tab.readOnly, tab.foreign, tab.sessionId, tab.workspace])
  const messages = useMemo(() => collapseRepeatedFailures(tab.messages), [tab.messages])
  const timeline = placeTimelineEvents(messages, tab.timelineEvents, hasEarlier)
  // Events newer than the moment this session was opened animate in; the ones
  // it opened with do not.
  const openedAt = tab.openedAt ?? 0

  const protectedIds = new Set(
    [...downloadsByMessage].filter(([, groups]) => groups.length > 0).map(([id]) => id),
  )
  const boundaryIds = new Set(
    [...timeline.before].filter(([, events]) => events.length > 0).map(([id]) => id),
  )
  const activity = conversationActivity(messages, protectedIds, boundaryIds)
  const renderAssistant = (
    m: Message,
    isLast: boolean,
    isStreamingMessage: boolean,
    prevCreatedAt?: number,
    history = false,
  ) => (
    <div
      key={m.id}
      data-message-id={m.id}
      className="transition-shadow"
      style={isLast || (scrollRef && messages.length > 40) ? undefined : DEFERRED_MESSAGE_STYLE}
    >
      {m.turnOrigin === 'autonomous' && !activity.before.has(m.id) && (
        <div className="mb-4 flex items-center gap-2 text-[11.5px] text-tertiary">
          <AlarmClock className="h-3.5 w-3.5" />
          <span className="whitespace-nowrap">{t('Resumed automatically')}</span>
          <div className="h-px flex-1 bg-border/60" />
        </div>
      )}
      <AssistantMessage
        message={m}
        provider={tab.agentRuntime}
        agentTitle={tab.title}
        activityHistory={history}
        teamId={teamId}
        sessionId={tab.sessionId}
        currentUrl={currentUrl}
        streaming={isStreamingMessage}
        now={isStreamingMessage ? now : 0}
        downloadGroups={downloadsByMessage.get(m.id)}
        prevCreatedAt={m.turnOrigin === 'autonomous' ? undefined : prevCreatedAt}
        isLatestReply={isLast}
        onStop={onStop}
        onApprovePlan={onApprovePlan}
        onRejectPlan={onRejectPlan}
        activePlanCanAct={activePlanCanAct ?? null}
        canReplyToQuestions={!tab.readOnly}
        canActOnPlans={
          (runtimeAllows(tab.runtimeState, 'send') || runtimeAllows(tab.runtimeState, 'reply')) &&
          !tab.readOnly
        }
        isTeamAdmin={isTeamAdmin}
        onOpenNgertiinLink={onOpenNgertiinLink}
        // Feedback is owner-only (backend 403s otherwise); read-only
        // team views get copy + time but no vote buttons.
        onMessageFeedback={tab.readOnly || tab.foreign ? undefined : onMessageFeedback}
        onRequestFeedbackComment={onRequestFeedbackComment}
      />
    </div>
  )

  return {
    tab,
    scrollRef,
    teamId,
    lastMsg,
    now,
    statusLabel,
    sendingFeedback,
    hasEarlier,
    captureEarlierAnchor,
    onLoadEarlier,
    onApprovePlan,
    onRejectPlan,
    onOpenNgertiinLink,
    onOpenAgentSettings,
    onEditMessage,
    isTeamAdmin,
    density,
    workspaceImport,
    messages,
    timeline,
    openedAt,
    activity,
    renderAssistant,
  }
}
