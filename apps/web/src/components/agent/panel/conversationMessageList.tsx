import { Loader2 } from 'lucide-react'
import { Fragment, useMemo } from 'react'
import { t } from '../../../i18n'
import { runtimeAllows, runtimeIsExecuting } from '../../../lib/runtimeExecution'
import { toolAnchorIds } from './chatTarget'
import { DecisionCardsProvider } from './DecisionCardsProvider'
import { AgentHomeAnimation } from './homeAnimation'
import { OpenQuestionCards } from './OpenQuestionCards'
import { CollapsedWorkView, LoadingText } from './partChrome'
import { TabSignInCard } from './TabSignInCard'
import { MovingSessionLine, TimelineEventLine } from './TimelineEventLine'
import { isShownMessage } from './turnBoundaries'
import { UserMessage } from './UserMessage'
import { VirtualRows } from './virtualRows'

import { useMessageRows } from './useMessageRows'

import type { Message } from './model'
import type { VirtualRow } from './virtualRows'

function estimateMessageHeight(message: Message, hasDownloads: boolean): number {
  let textChars = 0
  let newlines = 0
  let hasMedia = hasDownloads
  let hasCodeFence = false

  for (const part of message.parts) {
    if (part.type === 'text') {
      textChars += part.text.length
      newlines += part.text.match(/\n/g)?.length ?? 0
      if (!hasCodeFence && part.text.includes('```')) hasCodeFence = true
      if (!hasMedia && (/\/_reply-images\/|!\[/.test(part.text))) hasMedia = true
    } else if (part.type === 'image' || part.type === 'transfer-upload') {
      hasMedia = true
    }
  }
  if (message.role === 'user') {
    const lines = Math.max(1, Math.ceil(textChars / 68) + newlines)

    return 56 + Math.min(lines, 12) * 21 + (hasMedia ? 140 : 0)
  }
  const lines = Math.max(1, Math.ceil(textChars / 80) + newlines)

  return (
    84 +
    Math.min(lines, 24) * 22 +
    (hasCodeFence ? 140 : 0) +
    (hasMedia ? 340 : 0)
  )
}

function MessageList(props: Parameters<typeof useMessageRows>[0]) {
  const rows = useMessageRows(props)
  const {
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
    downloadsByMessage,
    renderAssistant,
  } = rows
  const canActOnPlans =
    (runtimeAllows(tab.runtimeState, 'send') || runtimeAllows(tab.runtimeState, 'reply')) &&
    !tab.readOnly
  const executing = runtimeIsExecuting(tab.runtimeState)

  const virtualRows: VirtualRow[] = useMemo(() => {
    const list: VirtualRow[] = []

    for (let mi = 0; mi < messages.length; mi += 1) {
      const m = messages[mi]

      if (activity.hidden.has(m.id) || !isShownMessage(m)) continue
      const isLast = m.id === lastMsg?.id
      const prevCreatedAt = messages[mi - 1]?.createdAt
      const isStreamingMessage = executing && isLast
      const beforeEvents = timeline.before.get(m.id)
      const beforeActivity = activity.before.get(m.id)
      const hasDownloads = Boolean(downloadsByMessage.get(m.id)?.length)

      list.push({
        key: m.id,
        estimate:
          estimateMessageHeight(m, hasDownloads) +
          (beforeEvents?.length ? beforeEvents.length * 36 : 0) +
          (beforeActivity?.length ? 36 : 0),
        anchors: [
          m.id,
          ...toolAnchorIds(m.parts),
          ...(beforeActivity?.flatMap((entry) => [entry.id, ...toolAnchorIds(entry.parts)]) ?? []),
        ],
        render: () => (
          <Fragment>
            {beforeEvents?.map((event) => (
              <TimelineEventLine
                key={`${event.at}-${event.text}`}
                event={event}
                reveal={Date.parse(event.at) > openedAt}
                teamId={teamId}
                onOpenNgertiinLink={onOpenNgertiinLink}
              />
            ))}
            {beforeActivity && (
              <CollapsedWorkView
                seconds={null}
                label={t('Activity')}
                messageIds={beforeActivity.map((entry) => entry.id)}
                steps={beforeActivity.flatMap((entry) => entry.parts)}
                toolCallIds={toolAnchorIds(beforeActivity.flatMap((entry) => entry.parts))}
              >
                {() =>
                  beforeActivity.map((entry) => renderAssistant(entry, false, false, undefined, true))
                }
              </CollapsedWorkView>
            )}
            {m.role === 'user' ? (
              <div
                key={m.id}
                data-message-id={m.id}
                className="mt-4 transition-shadow first:mt-0" // A new turn: the room goes above it.
              >
                <UserMessage
                  message={m}
                  teamId={teamId}
                  workspaceImport={workspaceImport}
                  onApprovePlan={onApprovePlan}
                  onRejectPlan={onRejectPlan}
                  canActOnPlans={canActOnPlans}
                  onOpenNgertiinLink={onOpenNgertiinLink}
                  onEdit={onEditMessage?.allowed(m) ? onEditMessage.edit : undefined}
                />
              </div>
            ) : (
              renderAssistant(m, isLast, isStreamingMessage, prevCreatedAt)
            )}
          </Fragment>
        ),
      })
    }

    return list
  }, [
    messages,
    activity,
    lastMsg?.id,
    executing,
    timeline.before,
    downloadsByMessage,
    openedAt,
    teamId,
    onOpenNgertiinLink,
    renderAssistant,
    workspaceImport,
    onApprovePlan,
    onRejectPlan,
    canActOnPlans,
    onEditMessage,
  ])

  return (
    // The composer's inner padding, so messages stay inside its edges.
    <div className="flex flex-col gap-4 px-3">
      {hasEarlier && (
        <div
          // Read by SessionFindBar: part of the conversation is not in the DOM.
          data-earlier-messages
          className="flex items-center justify-center gap-2 py-1 text-[11.5px] text-tertiary"
        >
          {tab.loadingEarlier ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              {t('Loading earlier messages…')}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                captureEarlierAnchor()
                onLoadEarlier?.()
              }}
              className="hover:text-main transition-colors"
            >
              {t(tab.historyWindowFull ? 'Browse earlier messages' : 'Load earlier messages')}
            </button>
          )}
        </div>
      )}
      {messages.length === 0 ? (
        <div className="flex min-h-[30vh] items-end">
          <AgentHomeAnimation />
        </div>
      ) : (
        <VirtualRows
          scope={JSON.stringify([teamId, tab.sessionId])}
          rows={virtualRows}
          scrollRef={scrollRef}
          gap={density === 'compact' ? 8 : density === 'zen' ? 22 : 16}
          estimate={200}
        />
      )}
      {timeline.trailing.map((event) => (
        <TimelineEventLine
          key={`${event.at}-${event.text}`}
          event={event}
          reveal={Date.parse(event.at) > openedAt}
          teamId={teamId}
          onOpenNgertiinLink={onOpenNgertiinLink}
        />
      ))}
      <OpenQuestionCards tab={tab} now={now} />
      {tab.movingTo && <MovingSessionLine label={tab.movingTo} />}
      {statusLabel && !tab.agentSetupRequired && (
        <div className="text-[13.5px] flex items-center gap-2">
          {sendingFeedback ? (
            <span role="status" className="text-tertiary">
              {statusLabel}
            </span>
          ) : runtimeIsExecuting(tab.runtimeState) ? (
            <LoadingText>{statusLabel}</LoadingText>
          ) : (
            <span role="status">{statusLabel}</span>
          )}
        </div>
      )}
      <TabSignInCard
        tab={tab}
        teamId={teamId}
        statusLabel={statusLabel}
        isTeamAdmin={isTeamAdmin}
        onOpenAgentSettings={onOpenAgentSettings}
      />
      {tab.error && (
        <div className="text-[13px] text-error bg-error/10 border border-error/20 rounded-md px-3 py-2">
          {tab.error}
        </div>
      )}
      <div className="h-px" />
    </div>
  )
}

/** The transcript; each choice card reads its answer from the replies after it. */
export function ConversationMessageList(props: Parameters<typeof MessageList>[0]) {
  return (
    <DecisionCardsProvider messages={props.tab.messages} waiting={props.tab.waitingAnswers}>
      <MessageList {...props} />
    </DecisionCardsProvider>
  )
}
