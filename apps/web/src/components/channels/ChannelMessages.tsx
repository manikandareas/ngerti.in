import { Ban, Clock, CornerUpLeft, Pause } from 'lucide-react'
import { memo, useCallback, useMemo, useState } from 'react'

import { t } from '../../i18n'
import { renderAtlasMentionLink, renderMemberMentionLink } from '../agent/panel/messageInlineLinks'
import { parseMessageMetadata } from '../agent/panel/messageMetadata'
import { useAgentLinks } from '../agent/panel/useAgentLinks'
import { VirtualRows } from '../agent/panel/virtualRows'
import { ContextMenu } from '../ContextMenu'

import { ChannelDelegation } from './ChannelDelegation'
import { ChannelMessage } from './ChannelPost'
import { endsInboxAnswer, replyTo, textOf } from './channelReply'
import { ChannelReplyFailed } from './ChannelReplyFailed'
import { Typing } from './ChannelTyping'
import {
  estimateChannelPostHeight,
  joinsChatRun,
  sentSinceOpening,
  startsTimeGap,
  timeGapLabel,
} from './chatTime'
import { useOpenAtPost } from './postJump'

import type { ChannelFixes } from './ChannelReplyFix'
import type { VirtualRow } from '../agent/panel/virtualRows'
import type {
  AgentMessageMetadata,
  AgentMessageReply,
  AgentPersistedMessage,
  AgentTimelineEvent,
  ChannelAgent,
} from '../../api'
import type { MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react'

/** A line from the chat itself. A permission result never repeats the command. */
function Notice({ event }: { event: AgentTimelineEvent }) {
  const permission = event.kind === 'permission_not_granted'
  const expired = event.outcome === 'expired'
  const Icon = permission ? (expired ? Clock : Ban) : Pause

  return (
    <div className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-surface-sunken" />
      <span className="flex items-center gap-1.5 rounded-full border border-line-control/60 bg-main px-3 py-1 text-[12px] text-secondary">
        <Icon className="h-3 w-3 shrink-0 text-warning" strokeWidth={2.5} />
        {permission
          ? expired
            ? t('Request expired')
            : t('Permission denied')
          : t(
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
const LINE_KINDS = new Set([
  'agents_paused',
  'agent_reply_failed',
  'delegated',
  'permission_not_granted',
])

export const ChannelMessages = memo(function ChannelMessages({
  botId,
  pendingPost,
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
  pendingPost?: boolean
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
  const links = useMemo(
    () => ({ channelId, renderLink, onLinkClick: onOpenNgertiinLink }),
    [channelId, renderLink, onOpenNgertiinLink],
  )
  // What was here on opening stays put; only posts that arrive later spring in.
  const owned = useMemo(
    () =>
      new Set(
        agents.filter((agent) => agent.ownerId === viewerId).map((agent) => agent.sessionId),
      ),
    [agents, viewerId],
  )
  const agentsById = useMemo(
    () => new Map(agents.map((agent) => [agent.sessionId, agent])),
    [agents],
  )
  const [openedAt] = useState(Date.now)
  const [menu, setMenu] = useState<{ reply: AgentMessageReply; x: number; y: number } | null>(null)
  const handleMenuMessage = useCallback(
    (message: AgentPersistedMessage, event: ReactMouseEvent) => {
      if (!onReply) return
      const reply = replyTo(message)

      if (reply) setMenu({ reply, x: event.clientX, y: event.clientY })
    },
    [onReply],
  )
  const handleReplyMessage = useCallback(
    (message: AgentPersistedMessage) => {
      if (!onReply) return
      const reply = replyTo(message)

      if (reply) onReply(reply)
    },
    [onReply],
  )

  const parsedEntries = useMemo(() => {
    return messages.map((message) => {
      const metadata: AgentMessageMetadata | undefined = parseMessageMetadata(message.metadata)
      const sender = metadata ? (metadata.sourceSessionId ?? metadata.sender.id) : undefined
      const at = stamp(metadata?.sentAt ?? message.createdAt)

      return { message, metadata, sender, at }
    })
  }, [messages])

  const rows: VirtualRow[] = useMemo(() => {
    const lastEvent = events.at(-1)
    let lastPostAt = 0

    for (const entry of parsedEntries) if (entry.at > lastPostAt) lastPostAt = entry.at
    const boundaries = [
      ...events.filter((event) => LINE_KINDS.has(event.kind)).map((event) => stamp(event.at)),
      ...extraRows.map((row) => row.at),
    ]
    const sameRun = (
      left: (typeof parsedEntries)[number] | undefined,
      right: (typeof parsedEntries)[number] | undefined,
    ) =>
      Boolean(
        left &&
          right &&
          joinsChatRun(
            { sender: left.sender, at: left.at },
            { sender: right.sender, at: right.at },
            boundaries,
          ),
      )

    const items: (VirtualRow & { at: number })[] = [
      ...parsedEntries.map((entry, i) => {
        const { message, metadata, sender, at } = entry
        // A time above the post starts a new run, as in iMessage.
        const gap = startsTimeGap(at, i > 0 ? parsedEntries[i - 1].at : undefined)
        const first = !sameRun(parsedEntries[i - 1], entry)
        const last = !sameRun(entry, parsedEntries[i + 1])
        const fresh = sentSinceOpening(at, openedAt)
        const ownAgent = owned.has(sender ?? '')
        const agent = sender ? agentsById.get(sender) : undefined
        const answeredInInbox = endsInboxAnswer(messages, i)

        return {
          at,
          key: message.id,
          estimate: estimateChannelPostHeight(textOf(message), message.parts, gap),
          render: () => (
            <>
              {gap && (
                <div className="pt-2 text-center text-[11px] text-tertiary tabular-nums">
                  {timeGapLabel(at)}
                </div>
              )}
              <ChannelMessage
                message={message}
                parsedMetadata={metadata}
                agent={agent}
                at={at}
                first={first}
                last={last}
                fresh={fresh}
                ownAgent={ownAgent}
                viewerId={viewerId}
                teamId={teamId}
                links={links}
                onOpenSession={onOpenSession}
                answeredInInbox={answeredInInbox}
                onMenuMessage={onReply ? handleMenuMessage : undefined}
                onReplyMessage={onReply ? handleReplyMessage : undefined}
              />
            </>
          ),
        }
      }),
      ...events
        .filter((event) => LINE_KINDS.has(event.kind))
        .map((event) => {
          const at = stamp(event.at)
          const actionable = event === lastEvent && at >= lastPostAt

          return {
            at,
            key: `event-${event.kind}-${event.at}`,
            estimate: 56,
            render: () =>
              event.kind === 'agents_paused' || event.kind === 'permission_not_granted' ? (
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
                  actionable={actionable}
                  ownedAgents={owned}
                  onOpenSession={onOpenSession}
                  fixes={fixes}
                />
              ),
          }
        }),
      ...extraRows.map((row) => ({ ...row, estimate: 140 })),
    ]

    return items.sort((a, b) => a.at - b.at)
  }, [
    parsedEntries,
    events,
    extraRows,
    openedAt,
    owned,
    agentsById,
    messages,
    viewerId,
    teamId,
    links,
    onOpenSession,
    onReply,
    handleMenuMessage,
    handleReplyMessage,
    agents,
    channelId,
    fixes,
  ])

  return (
    <div className="chat-redesign-timeline flex flex-col gap-3">
      <VirtualRows
        scope={JSON.stringify([viewerId, teamId, channelId])}
        rows={rows}
        scrollRef={scrollRef}
        gap={12}
        estimate={140}
      />
      <Typing agents={agents} channelId={channelId} botId={botId} pendingPost={pendingPost} />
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
})
