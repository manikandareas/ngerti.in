import clsx from 'clsx'
import { PanelRightOpen } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useChatSwitchShown } from '../../../lib/chatSwitchTiming'
import { WebsiteChatCards } from '../../../views/website/WebsiteCard'

import { AgentPreview } from './AgentPreview'
import { AssistantMessage } from './AssistantMessage'
import { ChatColumn } from './ChatColumn'
import { rememberedChatPosition, useChatScrollMemory } from './chatScrollMemory'
import { useComposerOverlay } from './composerOverlay'
import { FeedbackCommentDialog } from './conversationBanners'
import { isOwnMessage } from './conversationFollow'
import { ConversationMessageList } from './conversationMessageList'
import { lastStreamTokenFor, localCommandToolTokenFor } from './conversationStreamTokens'
import { HistoryPages } from './HistoryPages'
import { JumpToLatestButton } from './JumpToLatestButton'
import { fromPersistedMessages } from './persistence'
import { computeStatus } from './status'
import { isShownMessage } from './turnBoundaries'
import { TurnRail } from './TurnRail'
import { useConversationRead } from './useConversationRead'
import { useConversationScroll } from './useConversationScroll'
import { useJumpToLatest } from './useJumpToLatest'
import { UserMessage } from './UserMessage'
import { useTranscriptPageKeys } from './useTranscriptPageKeys'

import type { ConversationProps } from './conversationProps'

export function Conversation({
  tab: source,
  teamId,
  currentUrl,
  sidebar = false,
  composer = null,
  visible = true,
  onDockToSidebar,
  onStop,
  onApprovePlan,
  onRejectPlan,
  activePlanCanAct,
  onOpenNgertiinLink,
  onOpenAgentSettings,
  onEditMessage,
  isTeamAdmin = false,
  onLoadEarlier,
  onMessageFeedback,
}: ConversationProps) {
  // Keep the underlying transcript intact for resume. The work surface shows
  // outputs, user decisions and files, without the runtime's command log.
  const tab = useMemo(
    () =>
      source.flowWork
        ? {
            ...source,
            messages: source.messages.map((message) =>
              message.role !== 'assistant'
                ? message
                : {
                    ...message,
                    parts: message.parts.filter((part) =>
                      part.type === 'tool'
                        ? /(?:request_user_decision|update_user_decision|transfer_push|request_permission|exit_plan_mode)$/i.test(
                            part.toolName,
                          )
                        : !['reasoning', 'memory-ingest', 'memory-provenance'].includes(part.type),
                    ),
                  },
            ),
          }
        : source,
    [source],
  )
  const ref = useRef<HTMLDivElement>(null)
  const currentUserId = useCurrentUser()?.id
  const scrollKey = JSON.stringify([currentUserId, teamId, tab.sessionId])
  const remembered = rememberedChatPosition(scrollKey)
  const shouldFollowRef = useRef(!remembered)
  const restoringPosition = useChatScrollMemory(ref, scrollKey, tab.messages.length > 0, {
    base: tab.historyBaseIndex,
    loading: tab.loadingEarlier,
    messages: tab.messages,
    load: tab.historyWindowFull ? undefined : onLoadEarlier,
  })
  const unseenNewContentRef = useRef(false)
  const autoScrollUntilRef = useRef(0)
  const userScrollIntentVersionRef = useRef(0)
  const userLockedScrollRef = useRef(Boolean(remembered))
  const touchStartYRef = useRef<number | null>(null)
  // Assistant message awaiting the optional thumbs-down comment. The vote is
  // already recorded when this opens; the dialog only adds detail.
  const [feedbackCommentFor, setFeedbackCommentFor] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const lastMsg = tab.messages.findLast(isShownMessage)
  const lastMsgIsOwn = isOwnMessage(lastMsg, currentUserId, tab.foreign)
  const jump = useJumpToLatest(tab.messages, lastMsg?.id)
  const room = useComposerOverlay(composer)

  // A bar opening over the end keeps a transcript that follows the latest message at its end.
  useLayoutEffect(() => {
    const el = ref.current

    if (el && shouldFollowRef.current && !userLockedScrollRef.current)
      el.scrollTop = el.scrollHeight
  }, [room])
  const localCommandToolToken = useMemo(() => localCommandToolTokenFor(lastMsg), [lastMsg])
  const lastStreamToken = useMemo(() => lastStreamTokenFor(lastMsg), [lastMsg])
  const status = computeStatus(tab, lastMsg)
  const statusLabel = tab.flowWork && status ? t('Working…') : (status?.label ?? null)
  // Presentation only: bridge the local send and the next runtime snapshot.
  const sendingFeedback =
    !statusLabel &&
    tab.streaming &&
    lastMsg?.role === 'user' &&
    !tab.readOnly &&
    !tab.foreign &&
    !tab.error &&
    !tab.agentSetupRequired
  const displayStatusLabel = statusLabel ?? (sendingFeedback ? t('Sending…') : null)
  const {
    hasEarlier,
    scrollToBottom,
    captureEarlierAnchor,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
    handleUserScrollIntent,
    lockScrollToHistory,
    prepareHistoryJump,
  } = useConversationScroll({
    tab,
    restoringPosition,
    lastMsg,
    lastMsgIsOwn,
    lastStreamToken,
    localCommandToolToken,
    statusLabel: displayStatusLabel,
    onLoadEarlier: tab.historyWindowFull ? undefined : onLoadEarlier,
    ref,
    shouldFollowRef,
    unseenNewContentRef,
    autoScrollUntilRef,
    userScrollIntentVersionRef,
    userLockedScrollRef,
    touchStartYRef,
    setShowJumpToLatest: jump.setShow,
  })

  useConversationRead(tab.sessionId, visible)
  useChatSwitchShown(tab.sessionId, 'task', visible)
  useTranscriptPageKeys(ref, lockScrollToHistory, handleUserScrollIntent)

  // Reserve space above the messages for the floating page-mode controls.
  const floatingPreview = Boolean(useCodeHost())
  const preview = !tab.flowWork && visible && teamId && !tab.foreign && !tab.readOnly && (
    <AgentPreview
      key={JSON.stringify([
        currentUserId,
        teamId,
        tab.sessionId,
        tab.messages.findLast((m) => m.role === 'user')?.id,
      ])}
      tab={tab}
      teamId={teamId}
      floating={floatingPreview}
      room={room}
    />
  )
  const hasHeaderOverlay = Boolean(onDockToSidebar)

  return (
    <div className="relative flex-1 min-h-0">
      {floatingPreview && preview}
      {hasHeaderOverlay && (
        // Opaque raised island (composer recipe) — scrolling text disappears
        // behind it instead of colliding with ghost buttons.
        <div className="surface-raised absolute right-4 top-3 z-20 flex items-center gap-0.5 rounded-lg bg-agentCanvas p-0.5">
          {onDockToSidebar && (
            <button
              type="button"
              onClick={onDockToSidebar}
              className="h-7 w-7 rounded-md text-tertiary hover:text-main hover:bg-state-hover flex items-center justify-center transition-colors"
              title={t('Move to sidebar')}
              aria-label={t('Move to sidebar')}
            >
              <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>
      )}
      <div
        ref={ref}
        data-chat-scroll
        onScroll={handleScroll}
        onWheel={handleWheel}
        onPointerDown={handleUserScrollIntent}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        className={clsx(
          'h-full overflow-auto scrollbar-thin selectable',
          hasHeaderOverlay && 'pt-16',
        )}
        // Room at the top for a floating title bar and at the end for bars floating above the composer.
        style={{
          paddingTop: hasHeaderOverlay ? undefined : 'calc(1rem + var(--chat-titlebar-inset, 0px))',
          scrollPaddingTop: hasHeaderOverlay
            ? '4rem'
            : 'calc(1rem + var(--chat-titlebar-inset, 0px))',
          paddingBottom: `calc(1rem + ${String(room)}px)`,
        }}
      >
        <ChatColumn sidebar={sidebar}>
          <ConversationMessageList
            tab={tab}
            scrollRef={ref}
            teamId={teamId}
            currentUrl={currentUrl}
            lastMsg={lastMsg}
            now={0}
            statusLabel={displayStatusLabel}
            sendingFeedback={sendingFeedback}
            hasEarlier={hasEarlier}
            captureEarlierAnchor={captureEarlierAnchor}
            onLoadEarlier={tab.historyWindowFull ? () => setHistoryOpen(true) : onLoadEarlier}
            onStop={onStop}
            onApprovePlan={onApprovePlan}
            onRejectPlan={onRejectPlan}
            activePlanCanAct={activePlanCanAct}
            onOpenNgertiinLink={onOpenNgertiinLink}
            onOpenAgentSettings={onOpenAgentSettings}
            onEditMessage={onEditMessage}
            isTeamAdmin={isTeamAdmin}
            onMessageFeedback={onMessageFeedback}
            onRequestFeedbackComment={setFeedbackCommentFor}
          />
          {visible && teamId && !tab.foreign && !tab.readOnly && (
            <WebsiteChatCards
              teamId={teamId}
              sessionId={tab.sessionId}
              provider={tab.agentRuntime}
            />
          )}
          {!floatingPreview && preview}
        </ChatColumn>
      </div>
      {historyOpen && (tab.historyBaseIndex ?? 0) > 0 && (
        <HistoryPages
          key={JSON.stringify([teamId, tab.sessionId, tab.historyBaseIndex])}
          sessionId={tab.sessionId}
          teamId={teamId}
          before={tab.historyBaseIndex!}
          onClose={() => setHistoryOpen(false)}
        >
          {(stored) => (
            <div className="flex flex-col gap-4">
              {fromPersistedMessages(stored).map((message) =>
                message.role === 'user' ? (
                  <UserMessage
                    key={message.id}
                    message={message}
                    teamId={teamId}
                    onOpenNgertiinLink={onOpenNgertiinLink}
                  />
                ) : (
                  <AssistantMessage
                    key={message.id}
                    message={message}
                    teamId={teamId}
                    sessionId={tab.sessionId}
                    provider={tab.agentRuntime}
                    agentTitle={tab.title}
                    streaming={false}
                    now={0}
                    onOpenNgertiinLink={onOpenNgertiinLink}
                  />
                ),
              )}
            </div>
          )}
        </HistoryPages>
      )}
      <TurnRail messages={tab.messages} scrollRef={ref} onBeforeJump={prepareHistoryJump} />
      {jump.show && <JumpToLatestButton unseen={jump.unseen} onClick={scrollToBottom} />}
      {feedbackCommentFor && (
        <FeedbackCommentDialog
          onClose={() => setFeedbackCommentFor(null)}
          onSubmit={(comment) => {
            onMessageFeedback?.(tab.sessionId, feedbackCommentFor, 'down', comment)
            setFeedbackCommentFor(null)
          }}
        />
      )}
    </div>
  )
}
