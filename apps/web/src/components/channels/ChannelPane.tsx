import { clsx } from 'clsx'
import { Blocks } from 'lucide-react'
import { useCallback, useMemo, useRef } from 'react'
import { SessionFindBar } from '../../app/workspace/SessionFindBar'
import { t } from '../../i18n'
import { showBotAccess } from '../../lib/botDetailsPanel'
import { HistoryPages } from '../agent/panel/HistoryPages'
import { ChatColumn } from '../agent/panel/ChatColumn'
import { Composer } from '../agent/panel/Composer'
import { composerDraftKey } from '../agent/panel/composerDrafts'
import { FileDropZone } from '../agent/panel/FileDropZone'
import { SessionParticipants } from '../agent/SessionParticipants'
import { ChatSummaryToggle } from '../agent/summary/ChatSummaryToggle'
import { Button } from '../ui/button'
import { HeaderEdge } from '../ui/header-edge'
import { ChannelHeading } from './BotDetails'
import { BotStatusPill } from './BotStatusPill'
import { ChannelEmptyState } from './ChannelEmptyState'
import { ChiefIntroduction } from './ChiefIntroduction'
import { useChannelPermissions } from './useChannelPermissions'
import { ChannelMessages } from './ChannelMessages'
import { ReplyingBanner } from './channelParts'

import { BotPreview } from '../agent/panel/AgentPreview'
import { useChannelPane } from './useChannelPane.ts'
import { ChannelDetails } from './ChannelDetails'

import type { AgentMessageReply, AgentTimelineEvent } from '../../api'
import type { TimelineRow } from './ChannelMessages'

const EMPTY_EVENTS: AgentTimelineEvent[] = []
const EMPTY_EXTRA_ROWS: TimelineRow[] = []

export function ChannelPane(props: Parameters<typeof useChannelPane>[0]) {
  const channelPane = useChannelPane(props)
  const {
    teamId,
    channelId,
    user,
    visible,
    grip,
    titlebarLeading,
    titlebarClassName,
    onOpenSession,
    onOpenTask,
    onOpenNgertiinLink,
    fixes,
    detail,
    chat,
    agents,
    refresh,
    pane,
    sidebar,
    groupSummary,
    historyOpen,
    setHistoryOpen,
    restore,
    setRestore,
    replying,
    setReplying,
    setComposer,
    scrollRef,
    dropRef,
    title,
    bot,
    preparingFirstReply,
    firstReplyFailed,
    botOwned,
    controls,
    chief,
    needsRuntime,
    canOpenTask,
    messages,
    linked,
    questions,
    send,
    focusComposer,
  } = channelPane

  const permissions = useChannelPermissions({
    teamId,
    channelId,
    agents,
    viewerId: user.id,
    onOpenSession: onOpenTask ?? onOpenSession,
    enabled: visible && detail !== null && !detail.readOnly && !needsRuntime,
    privateBotId: botOwned ? bot : undefined,
  })
  const extraRows = useMemo(
    () =>
      questions.rows.length === 0 && linked.rows.length === 0 && permissions.length === 0
        ? (EMPTY_EXTRA_ROWS as typeof questions.rows)
        : [...questions.rows, ...linked.rows, ...permissions],
    [questions.rows, linked.rows, permissions],
  )
  const canReply = Boolean(detail && !detail.readOnly && !needsRuntime)
  const handleReply = useCallback(
    (reply: AgentMessageReply) => {
      setReplying(reply)
      focusComposer()
    },
    [setReplying, focusComposer],
  )
  const timelineEvents = detail?.timelineEvents ?? EMPTY_EVENTS
  const chatRef = useRef<HTMLDivElement>(null)

  return (
    <FileDropZone
      target={dropRef}
      className="chat-titlebar-overlay-host relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div
        className={clsx(
          'workspace-agent-titlebar sheet-titlebar-row chat-titlebar-overlay flex items-center gap-2 pl-3 pr-3',
          titlebarClassName,
        )}
      >
        {titlebarLeading}
        <div className="titlebar-drag flex min-w-0 flex-1 self-stretch items-center gap-2 overflow-hidden text-[13px] font-medium text-secondary">
          <ChannelHeading chat={chat} title={title} visible={visible} />
          <BotStatusPill
            teamId={teamId}
            botId={bot}
            channelId={channelId}
            chat={scrollRef}
            onOpenTask={canOpenTask ? (onOpenTask ?? onOpenSession) : undefined}
            onOpenLink={onOpenNgertiinLink}
          />
        </div>
        {/* A Bot's 1:1 chat stays the two of you; a group chat starts from "+" on Bots. */}
        {!bot && (
          <SessionParticipants
            key={channelId}
            sessionId={channelId}
            teamId={teamId}
            title={title}
            currentUserId={user.id}
            canManage={detail?.isOwner === true || detail?.canManage === true}
            compact={false}
            channel={
              detail
                ? {
                    agents,
                    ownerId: detail.owner?.id ?? (detail.isOwner ? user.id : ''),
                    onAgentsChange: refresh,
                  }
                : undefined
            }
          />
        )}
        {(groupSummary || (sidebar && bot)) && (
          <ChatSummaryToggle
            active={visible && (pane?.active ?? true) && (!sidebar || sidebar.owner === channelId)}
            sessionId={bot ?? channelId}
          />
        )}
        {grip}
      </div>
      <div className="relative flex min-h-0 flex-1">
        <div ref={chatRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <SessionFindBar
            key={channelId}
            rootRef={chatRef}
            active={visible && (pane?.active ?? true)}
          />
          <HeaderEdge
            ref={scrollRef}
            className="header-edge--overlay min-h-0 flex-1 overflow-y-auto scrollbar-thin pt-[calc(44px+1.25rem)] scroll-pt-[calc(44px+1.25rem)] selectable"
          >
            {/* The column: one box, so its height says when anything below grows, and
            the one width every row takes, the composer's own. */}
            <ChatColumn>
              {detail && messages.length === 0 && (
                <ChannelEmptyState
                  faces={detail.faces}
                  title={title}
                  bot={Boolean(bot)}
                  awaitingSetup={needsRuntime && !chief?.setupRuntimeId}
                  preparingFirstReply={preparingFirstReply}
                  firstReplyFailed={firstReplyFailed}
                  banner={questions.banner}
                />
              )}
              {detail && (detail.messagesFirstIndex ?? 0) > 0 && (
                <div data-earlier-messages className="py-2 text-center text-xs text-tertiary">
                  <button className="hover:text-main" onClick={() => setHistoryOpen(true)}>
                    {t('Browse earlier messages')}
                  </button>
                </div>
              )}
              {historyOpen && detail && (detail.messagesFirstIndex ?? 0) > 0 && (
                <HistoryPages
                  sessionId={channelId}
                  teamId={teamId}
                  before={detail.messagesFirstIndex!}
                  onClose={() => setHistoryOpen(false)}
                >
                  {(older) => (
                    <ChannelMessages
                      botId={bot}
                      messages={older}
                      events={[]}
                      agents={agents}
                      viewerId={user.id}
                      teamId={teamId}
                      onOpenSession={onOpenSession}
                      onOpenNgertiinLink={onOpenNgertiinLink}
                      channelId={channelId}
                    />
                  )}
                </HistoryPages>
              )}
              {detail && linked.more}
              {detail && (
                <ChannelMessages
                  botId={bot}
                  scrollRef={scrollRef}
                  messages={messages}
                  events={timelineEvents}
                  agents={agents}
                  viewerId={user.id}
                  teamId={teamId}
                  onOpenSession={onOpenSession}
                  onOpenNgertiinLink={onOpenNgertiinLink}
                  channelId={channelId}
                  extraRows={extraRows}
                  fixes={fixes}
                  onReply={canReply ? handleReply : undefined}
                />
              )}
              {visible && bot && botOwned && !detail?.readOnly && (
                <BotPreview key={bot} teamId={teamId} botId={bot} channelId={channelId} />
              )}
            </ChatColumn>
          </HeaderEdge>
          <ChatColumn>
            {/* Inset past the faces on both sides, so the reply bar and the composer
            line up with the bubbles: a face and its gap (2.375rem) on each side. */}
            <div
              ref={setComposer}
              className="relative px-[2.375rem]"
              onKeyDown={(event) => {
                if (event.key === 'Escape' && replying && !event.defaultPrevented) setReplying(null)
              }}
            >
              {needsRuntime && chief ? (
                visible && <ChiefIntroduction teamId={teamId} settings={chief} />
              ) : (
                <>
                  {replying && (
                    <ReplyingBanner reply={replying} onCancel={() => setReplying(null)} />
                  )}
                  <Composer
                    variant={bot ? 'bot' : 'compact'}
                    onSend={send}
                    onStop={() => {}}
                    readOnly={detail?.readOnly === true}
                    pendingSeed={restore}
                    onSeedConsumed={() => setRestore(null)}
                    draftKey={composerDraftKey(teamId, channelId)}
                    dropRegisterRef={dropRef}
                    mentionScope={{
                      teamId,
                      sessionId: channelId,
                      only: { agentIds: agents.map((agent) => agent.sessionId), selfId: user.id },
                    }}
                    placeholder={t('Message {name}', { name: title })}
                    setupAction={
                      bot && botOwned ? (
                        <Button
                          variant="plain"
                          className="flex size-8 items-center justify-center rounded-full text-secondary hover:bg-state-hover hover:text-main"
                          aria-label={t('Tools')}
                          title={t('Tools')}
                          onClick={showBotAccess}
                        >
                          <Blocks className="size-4" strokeWidth={1.8} />
                        </Button>
                      ) : undefined
                    }
                    {...controls}
                  />
                </>
              )}
            </div>
          </ChatColumn>
        </div>
        <ChannelDetails channelPane={channelPane} />
      </div>
    </FileDropZone>
  )
}
