import { useCallback, useMemo, useRef, useState } from 'react'

import { SessionFindBar } from '../../app/workspace/SessionFindBar'
import { ChatColumn } from '../agent/panel/ChatColumn'
import { FileDropZone } from '../agent/panel/FileDropZone'
import { HeaderEdge } from '../ui/header-edge'

import { ChannelComposer } from './ChannelComposer'
import { ChannelDetails } from './ChannelDetails'
import { ChannelTimeline } from './ChannelTimeline'
import { ChannelTitlebar } from './ChannelTitlebar'
import { useChannelPane } from './useChannelPane.ts'
import { useChannelPermissions } from './useChannelPermissions'

import type { TimelineRow } from './ChannelMessages'
import type { AgentMessageReply } from '../../api'

const EMPTY_EXTRA_ROWS: TimelineRow[] = []

export function ChannelPane(props: Parameters<typeof useChannelPane>[0]) {
  const channelPane = useChannelPane(props)
  const [switching, setSwitching] = useState<string>()
  const {
    teamId,
    channelId,
    user,
    visible,
    onOpenSession,
    onOpenTask,
    detail,
    agents,
    pane,
    setReplying,
    setWorkReply,
    scrollRef,
    dropRef,
    bot,
    botOwned,
    chief,
    needsRuntime,
    linked,
    questions,
    focusComposer,
  } = channelPane
  const offer = needsRuntime ? chief?.managedOffer : undefined
  const choosing = offer !== undefined && switching === offer.selectionId
  const canReply = detail !== null && !detail.readOnly && !needsRuntime

  const permissions = useChannelPermissions({
    teamId,
    channelId,
    agents,
    viewerId: user.id,
    onOpenSession: onOpenTask ?? onOpenSession,
    enabled: visible && canReply,
    privateBotId: botOwned ? bot : undefined,
  })
  const extraRows = useMemo(
    () =>
      questions.rows.length === 0 && linked.rows.length === 0 && permissions.length === 0
        ? EMPTY_EXTRA_ROWS
        : [...questions.rows, ...linked.rows, ...permissions],
    [questions.rows, linked.rows, permissions],
  )
  const handleReply = useCallback(
    (reply: AgentMessageReply) => {
      setWorkReply(null)
      setReplying(reply)
      focusComposer()
    },
    [setReplying, setWorkReply, focusComposer],
  )
  const chatRef = useRef<HTMLDivElement>(null)

  return (
    <FileDropZone
      target={dropRef}
      className="chat-titlebar-overlay-host relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <ChannelTitlebar channelPane={channelPane} />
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
              <ChannelTimeline
                channelPane={channelPane}
                extraRows={extraRows}
                suggestPrompts={offer !== undefined && !choosing}
                onReply={canReply ? handleReply : undefined}
              />
            </ChatColumn>
          </HeaderEdge>
          <ChatColumn>
            <ChannelComposer
              channelPane={channelPane}
              offer={offer}
              choosing={choosing}
              setSwitching={setSwitching}
            />
          </ChatColumn>
        </div>
        <ChannelDetails channelPane={channelPane} />
      </div>
    </FileDropZone>
  )
}
