import { Loader2 } from 'lucide-react'
import { Fragment } from 'react'
import { t } from '../../../i18n'
import { runtimeAllows, runtimeIsExecuting } from '../../../lib/runtimeExecution'
import { toolAnchorIds } from './chatTarget'
import { DecisionCardsProvider } from './DecisionCardsProvider'
import { AgentHomeAnimation } from './homeAnimation'
import { OpenQuestionCards } from './OpenQuestionCards'
import { CollapsedWorkView, LoadingText } from './partChrome'
import { DEFERRED_MESSAGE_STYLE } from './status'
import { TabSignInCard } from './TabSignInCard'
import { MovingSessionLine, TimelineEventLine } from './TimelineEventLine'
import { isShownMessage } from './turnBoundaries'
import { UserMessage } from './UserMessage'
import { VirtualRows } from './virtualRows'

import { useMessageRows } from './useMessageRows'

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
    renderAssistant,
  } = rows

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
          rows={messages.flatMap((m, mi) => {
            if (activity.hidden.has(m.id) || !isShownMessage(m)) return []
            const isLast = m.id === lastMsg?.id
            // Turn start for the "Worked for Xs" fold: the preceding user
            // message's persisted time.
            const prevCreatedAt = messages[mi - 1]?.createdAt
            // Only the last message can be streaming, and only a running tool
            // reads `now` — so historical messages get a frozen `now`, keeping
            // their memoized render stable across the 1s streaming tick.
            const isStreamingMessage = runtimeIsExecuting(tab.runtimeState) && isLast
            // Defer paint on everything but the last message (see
            // DEFERRED_MESSAGE_STYLE) so a growing/streaming tail stays live.
            const wrapperStyle =
              isLast || (scrollRef && messages.length > 40) ? undefined : DEFERRED_MESSAGE_STYLE

            const message =
              m.role === 'user' ? (
                <div
                  key={m.id}
                  data-message-id={m.id}
                  className="mt-4 transition-shadow first:mt-0" // A new turn: the room goes above it.
                  style={wrapperStyle}
                >
                  <UserMessage
                    message={m}
                    teamId={teamId}
                    workspaceImport={workspaceImport}
                    onApprovePlan={onApprovePlan}
                    onRejectPlan={onRejectPlan}
                    canActOnPlans={
                      (runtimeAllows(tab.runtimeState, 'send') ||
                        runtimeAllows(tab.runtimeState, 'reply')) &&
                      !tab.readOnly
                    }
                    onOpenNgertiinLink={onOpenNgertiinLink}
                    onEdit={onEditMessage?.allowed(m) ? onEditMessage.edit : undefined}
                  />
                </div>
              ) : (
                renderAssistant(m, isLast, isStreamingMessage, prevCreatedAt)
              )

            return [
              {
                key: m.id,
                anchors: [
                  m.id,
                  ...toolAnchorIds(m.parts),
                  ...(activity.before
                    .get(m.id)
                    ?.flatMap((entry) => [entry.id, ...toolAnchorIds(entry.parts)]) ?? []),
                ],
                node: (
                  <Fragment>
                    {timeline.before.get(m.id)?.map((event) => (
                      <TimelineEventLine
                        key={`${event.at}-${event.text}`}
                        event={event}
                        reveal={Date.parse(event.at) > openedAt}
                        teamId={teamId}
                        onOpenNgertiinLink={onOpenNgertiinLink}
                      />
                    ))}
                    {activity.before.has(m.id) && (
                      <CollapsedWorkView
                        seconds={null}
                        label={t('Activity')}
                        messageIds={activity.before.get(m.id)?.map((entry) => entry.id)}
                        steps={activity.before.get(m.id)?.flatMap((entry) => entry.parts)}
                        toolCallIds={toolAnchorIds(
                          activity.before.get(m.id)?.flatMap((entry) => entry.parts) ?? [],
                        )}
                      >
                        {() =>
                          activity.before
                            .get(m.id)
                            ?.map((entry) => renderAssistant(entry, false, false, undefined, true))
                        }
                      </CollapsedWorkView>
                    )}
                    {message}
                  </Fragment>
                ),
              },
            ]
          })}
          scrollRef={scrollRef}
          gap={density === 'compact' ? 8 : density === 'zen' ? 22 : 16}
          estimate={240}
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
