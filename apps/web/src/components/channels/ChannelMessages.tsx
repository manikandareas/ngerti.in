import { CornerUpLeft, Pause } from 'lucide-react'
import { useCallback, useState } from 'react'

import { t } from '../../i18n'
import { renderAtlasMentionLink, renderMemberMentionLink } from '../agent/panel/messageInlineLinks'
import { parseMessageMetadata } from '../agent/panel/messageMetadata'
import { useAgentLinks } from '../agent/panel/useAgentLinks'
import { VirtualRows } from '../agent/panel/virtualRows'
import { ContextMenu } from '../ContextMenu'

import { ChannelDelegation } from './ChannelDelegation'
import { ChannelMessage } from './ChannelPost'
import { endsInboxAnswer, replyTo } from './channelReply'
import { ChannelReplyFailed } from './ChannelReplyFailed'
import { Typing } from './ChannelTyping'
import { joinsChatRun, sentSinceOpening, startsTimeGap, timeGapLabel } from './chatTime'
import { useOpenAtPost } from './postJump'

import type { ChannelFixes } from './ChannelReplyFix'
import type {
  AgentMessageReply,
  AgentPersistedMessage,
  AgentTimelineEvent,
  ChannelAgent,
} from '../../api'
import type { ReactNode, RefObject } from 'react'

/** Who posted: the sender's id, so consecutive posts from one sender form a run. */
function senderOf(message: AgentPersistedMessage): string | undefined {
  const metadata = parseMessageMetadata(message.metadata)

  return metadata ? (metadata.sourceSessionId ?? metadata.sender.id) : undefined
}

/** A line from the chat itself: its loop guard paused agents. */
function Notice({ event }: { event: AgentTimelineEvent }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-surface-sunken" />
      <span className="flex items-center gap-1.5 rounded-full border border-line-control/60 bg-main px-3 py-1 text-[12px] text-secondary">
        <Pause className="h-3 w-3 shrink-0 text-warning" strokeWidth={2.5} />
        {t(
          'Bots paused after {count} replies to each other. They pick up again when someone posts.',
          { count: event.turns ?? 10 },
        )}
      </span>
      <span className="h-px flex-1 bg-surface-sunken" />
    </div>
  )
}

/** A line placed in the chat by its time, beside the posts. */
export type TimelineRow = { at: number; key: string; node: ReactNode }

const stamp = (value: string | undefined) => Date.parse(value ?? '') || 0
// The chat's own lines among its timeline events; the rest belong to a Task's transcript.
const LINE_KINDS = new Set(['agents_paused', 'agent_reply_failed', 'delegated'])
const postedAt = (message: AgentPersistedMessage) =>
  stamp(parseMessageMetadata(message.metadata)?.sentAt ?? message.createdAt)

export function ChannelMessages({
  botId,
  messages,
  events,
  agents,
  viewerId,
  teamId,
  onOpenSession,
  onOpenNgertiinLink,
  channelId,
  onReply,
  extraRows = [],
  fixes,
  scrollRef,
}: {
  botId?: string
  messages: AgentPersistedMessage[]
  events: AgentTimelineEvent[]
  agents: ChannelAgent[]
  viewerId: string
  teamId: string
  onOpenSession: (sessionId: string) => void
  onOpenNgertiinLink?: (href: string, beside?: boolean) => boolean
  channelId: string
  /** Replies to a post; absent where the viewer cannot post. */
  onReply?: (reply: AgentMessageReply) => void
  /** Other lines in the timeline, such as the questions a Bot's chat waits on. */
  extraRows?: TimelineRow[]
  /** What the workspace lends to repair an agent that could not reply. */
  fixes?: ChannelFixes
  scrollRef?: RefObject<HTMLDivElement | null>
}) {
  const renderAgentLink = useAgentLinks(teamId, onOpenNgertiinLink)

  useOpenAtPost(channelId)
  // One function across renders: a new one makes every post rebuild its text,
  // which drops a selection the reader is dragging.
  const renderLink = useCallback(
    (href: string, children: ReactNode) =>
      renderMemberMentionLink(href, children, teamId) ??
      renderAtlasMentionLink(href, children, onOpenNgertiinLink) ??
      renderAgentLink(href, children),
    [teamId, renderAgentLink, onOpenNgertiinLink],
  )
  const links = { channelId, renderLink, onLinkClick: onOpenNgertiinLink }
  // What was here on opening stays put; only posts that arrive later spring in.
  const owned = new Set(
    agents.filter((agent) => agent.ownerId === viewerId).map((agent) => agent.sessionId),
  )
  const [openedAt] = useState(Date.now)
  const [menu, setMenu] = useState<{ reply: AgentMessageReply; x: number; y: number } | null>(null)
  const lastEvent = events.at(-1)
  const lastPostAt = Math.max(0, ...messages.map(postedAt))
  const boundaries = [
    ...events.filter((event) => LINE_KINDS.has(event.kind)).map((event) => stamp(event.at)),
    ...extraRows.map((row) => row.at),
  ]
  const sameRun = (left: AgentPersistedMessage | undefined, right: AgentPersistedMessage | undefined) =>
    Boolean(left && right && joinsChatRun(
      { sender: senderOf(left), at: postedAt(left) },
      { sender: senderOf(right), at: postedAt(right) },
      boundaries,
    ))
  // Posts and timeline lines in the order they happened.
  const rows: TimelineRow[] = [
    ...messages.map((message, i) => {
      const at = postedAt(message)
      // A time above the post starts a new run, as in iMessage.
      const gap = startsTimeGap(at, i > 0 ? postedAt(messages[i - 1]) : undefined)

      return {
        at,
        key: message.id,
        node: (
          <>
            {gap && (
              <div className="pt-2 text-center text-[11px] text-tertiary tabular-nums">
                {timeGapLabel(at)}
              </div>
            )}
            <ChannelMessage
              message={message}
              agent={agents.find((agent) => agent.sessionId === senderOf(message))}
              at={at}
              first={!sameRun(messages[i - 1], message)}
              last={!sameRun(message, messages[i + 1])}
              fresh={sentSinceOpening(at, openedAt)}
              ownAgent={owned.has(senderOf(message) ?? '')}
              viewerId={viewerId}
              teamId={teamId}
              links={links}
              onOpenSession={onOpenSession}
              answeredInInbox={endsInboxAnswer(messages, i)}
              onMenu={
                onReply &&
                ((event) => {
                  const reply = replyTo(message)

                  if (reply) setMenu({ reply, x: event.clientX, y: event.clientY })
                })
              }
              onReply={
                onReply &&
                (() => {
                  const reply = replyTo(message)

                  if (reply) onReply(reply)
                })
              }
            />
          </>
        ),
      }
    }),
    ...events
      .filter((event) => LINE_KINDS.has(event.kind))
      .map((event) => ({
        at: stamp(event.at),
        key: `event-${event.kind}-${event.at}`,
        node:
          event.kind === 'agents_paused' ? (
            <Notice event={event} />
          ) : event.kind === 'delegated' ? (
            <ChannelDelegation event={event} teamId={teamId} onOpenSession={onOpenSession} />
          ) : (
            <ChannelReplyFailed
              event={event}
              agents={agents}
              channelId={channelId}
              teamId={teamId}
              // Only the newest line: anything after it, a post or a reply, moved past it.
              actionable={event === lastEvent && stamp(event.at) >= lastPostAt}
              ownedAgents={owned}
              onOpenSession={onOpenSession}
              fixes={fixes}
            />
          ),
      })),
    ...extraRows,
  ].sort((a, b) => a.at - b.at)

  return (
    <div className="chat-redesign-timeline flex flex-col gap-3">
      <VirtualRows scope={JSON.stringify([viewerId,teamId,channelId])} rows={rows} scrollRef={scrollRef} gap={12} estimate={300} />
      <Typing agents={agents} channelId={channelId} botId={botId} />
      {menu && onReply && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              key: 'reply',
              label: t('Reply'),
              icon: CornerUpLeft,
              onSelect: () => onReply(menu.reply),
            },
          ]}
        />
      )}
    </div>
  )
}
