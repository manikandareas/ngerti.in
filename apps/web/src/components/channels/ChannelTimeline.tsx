import { BotPreview } from '../agent/panel/AgentPreview'
import { CloudPrompts } from '../cloud/CloudPrompts'

import { ChannelEmptyState } from './ChannelEmptyState'
import { ChannelMessages } from './ChannelMessages'
import { EarlierMessages } from './EarlierMessages'

import type { TimelineRow } from './ChannelMessages'
import type { ChannelPaneModel } from './useChannelPane.ts'
import type { AgentMessageReply, AgentTimelineEvent } from '../../api'

const EMPTY_EVENTS: AgentTimelineEvent[] = []

/** Everything said in the chat, or its introduction while nothing has been. */
export function ChannelTimeline({
  channelPane,
  extraRows,
  suggestPrompts,
  onReply,
}: {
  channelPane: ChannelPaneModel
  extraRows: TimelineRow[]
  /** An empty chat that can already send offers first requests to pick from. */
  suggestPrompts: boolean
  onReply?: (reply: AgentMessageReply) => void
}) {
  const {
    teamId,
    channelId,
    user,
    visible,
    onOpenSession,
    onOpenNgertiinLink,
    fixes,
    detail,
    agents,
    setRestore,
    scrollRef,
    title,
    bot,
    preparingFirstReply,
    firstReplyFailed,
    botOwned,
    chief,
    needsRuntime,
    messages,
    linked,
    questions,
    focusComposer,
  } = channelPane
  const empty = detail !== null && messages.length === 0

  return (
    <>
      {empty && (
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
      {empty && suggestPrompts && (
        <CloudPrompts
          choose={(text) => {
            setRestore({ text, nonce: Date.now(), mode: 'text' })
            focusComposer()
          }}
        />
      )}
      <EarlierMessages channelPane={channelPane} />
      {detail && linked.more}
      {detail && (
        <ChannelMessages
          botId={bot}
          scrollRef={scrollRef}
          pendingPost={messages.length > detail.messages.length}
          messages={messages}
          events={detail.timelineEvents ?? EMPTY_EVENTS}
          agents={agents}
          viewerId={user.id}
          teamId={teamId}
          onOpenSession={onOpenSession}
          onOpenNgertiinLink={onOpenNgertiinLink}
          channelId={channelId}
          extraRows={extraRows}
          fixes={fixes}
          onReply={onReply}
        />
      )}
      {visible && bot && botOwned && !detail?.readOnly && (
        <BotPreview key={bot} teamId={teamId} botId={bot} channelId={channelId} />
      )}
    </>
  )
}
