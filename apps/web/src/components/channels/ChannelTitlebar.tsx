import { clsx } from 'clsx'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { SessionParticipants } from '../agent/SessionParticipants'
import { ChatSummaryToggle } from '../agent/summary/ChatSummaryToggle'

import { ChannelHeading } from './BotDetails'
import { ChatWorkMenu } from './ChatWorkMenu'
import { BotStatusPill } from './BotStatusPill'

import type { ChannelPaneModel } from './useChannelPane.ts'

function ChannelParticipants({ channelPane }: { channelPane: ChannelPaneModel }) {
  const { teamId, channelId, user, detail, agents, refresh, title } = channelPane

  return (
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
              onAgentsChange: () => {
                refresh()
                void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
              },
            }
          : undefined
      }
    />
  )
}

/** The chat's name and status, its people, and the way to its details. */
export function ChannelTitlebar({ channelPane }: { channelPane: ChannelPaneModel }) {
  const {
    teamId,
    channelId,
    visible,
    grip,
    titlebarLeading,
    titlebarClassName,
    onOpenSession,
    onOpenTask,
    onOpenNgertiinLink,
    chat,
    pane,
    sidebar,
    groupSummary,
    scrollRef,
    title,
    bot,
    linked,
  } = channelPane

  return (
    <div
      className={clsx(
        'workspace-agent-titlebar sheet-titlebar-row chat-titlebar-overlay flex items-center gap-2 pl-3 pr-3',
        titlebarClassName,
      )}
    >
      {titlebarLeading}
      <div className="titlebar-drag flex min-w-0 flex-1 self-stretch items-center gap-2 overflow-hidden text-[13px] font-medium text-secondary">
        <ChannelHeading chat={chat} title={title} visible={visible} />
        {linked.work.length > 0 ? (
          <ChatWorkMenu linked={linked} onOpen={onOpenTask ?? onOpenSession} />
        ) : (
          <BotStatusPill
            teamId={teamId}
            botId={bot}
            channelId={channelId}
            chat={scrollRef}
            onOpenLink={onOpenNgertiinLink}
          />
        )}
      </div>
      {/* A Bot's 1:1 chat stays the two of you; a group chat starts from New. */}
      {!bot && <ChannelParticipants channelPane={channelPane} />}
      {(groupSummary || (sidebar && bot)) && (
        <ChatSummaryToggle
          active={visible && (pane?.active ?? true) && (!sidebar || sidebar.owner === channelId)}
          sessionId={bot ?? channelId}
        />
      )}
      {grip}
    </div>
  )
}
