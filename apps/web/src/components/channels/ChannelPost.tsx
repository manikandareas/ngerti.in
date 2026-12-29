import clsx from 'clsx'
import { Inbox } from 'lucide-react'
import { memo } from 'react'

import { t } from '../../i18n'
import { useAgentAvatarBackground } from '../../lib/agentAvatarChoices'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import { BOT_AVATAR_BACKGROUNDS } from '../../lib/botAvatarBackgrounds'
import { AgentAvatar } from '../agent/AgentAvatar'
import { MessageResponse } from '../agent/MessageResponse'
import { useAnimateOnce } from '../agent/panel/chatMedia'
import { BriefingActions } from './BriefingActions'
import { linkMentions } from '../agent/panel/messageMentionText'
import { parseMessageMetadata } from '../agent/panel/messageMetadata'
import { ReplyQuote } from '../agent/panel/ReplyQuote'
import { Avatar } from '../Avatar'

import { ChannelFiles } from './ChannelFiles'
import { textOf } from './channelReply'
import { isChannelRecord, speaksInChannel } from './channelSpeakers'
import { exactTime } from './chatTime'
import { channelFiles } from './postFiles'
import { ReplyButton } from './ReplyButton'

import type { AgentMessageMetadata, AgentPersistedMessage, ChannelAgent } from '../../api'
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from 'react'

export type Links = {
  renderLink: (href: string, children: ReactNode) => ReactNode
  onLinkClick?: (href: string, beside?: boolean) => boolean
  /** The chat: its files load through it, so every member sees them. */
  channelId: string
}

/**
 * One post: yours on the right in a bubble a shade apart, everyone else's on
 * the left, an agent's filled and a person's outlined. The first post of a run carries the avatar and name; an agent's open its session.
 */
export const ChannelMessage = memo(function ChannelMessage({
  message,
  parsedMetadata,
  agent,
  at,
  first,
  last = true,
  fresh,
  ownAgent,
  viewerId,
  teamId,
  links,
  onOpenSession,
  onMenu,
  onReply,
  onMenuMessage,
  onReplyMessage,
  answeredInInbox,
}: {
  message: AgentPersistedMessage
  /** Optional pre-parsed metadata to avoid redundant parsing across renders. */
  parsedMetadata?: AgentMessageMetadata
  agent?: ChannelAgent
  /** When it was posted: the exact time shows on hover. */
  at: number
  first: boolean
  last?: boolean
  /** Arrived while the channel was open: it springs in once. */
  fresh: boolean
  /** The viewer's own agent: its face and name open its session. */
  ownAgent: boolean
  viewerId: string
  teamId: string
  /** The same link handling as a conversation's messages: Ngertiin links open in the app. */
  links: Links
  onOpenSession: (sessionId: string) => void
  /** Right-click: the post's menu, unless text is selected to copy. */
  onMenu?: (event: ReactMouseEvent) => void
  /** Replies to the post from the button beside it on hover; absent where the viewer cannot. */
  onReply?: () => void
  /** Stable per-list menu handler so rows stay memoized. */
  onMenuMessage?: (message: AgentPersistedMessage, event: ReactMouseEvent) => void
  /** Stable per-list reply handler so rows stay memoized. */
  onReplyMessage?: (message: AgentPersistedMessage) => void
  /** The last post of an answer given in the Inbox: it says so beneath. */
  answeredInInbox?: boolean
}) {
  const metadata = parsedMetadata ?? parseMessageMetadata(message.metadata)
  const animateIn = useAnimateOnce(`channel-post:${message.id}`, fresh)
  const text = textOf(message)
  const posted = channelFiles(message)
  const seenBackground = useAgentAvatarBackground(metadata?.sourceSessionId ?? metadata?.sender.id ?? '')
  const background = seenBackground === undefined ? agent?.avatarBackground : seenBackground
  const tint = background && background !== 'none' && (BOT_AVATAR_BACKGROUNDS as readonly string[]).includes(background) ? background : 'slate'
  const color = { '--cb-tint': `var(--color-avatar-${tint})` } as CSSProperties
  const position = first ? (last ? undefined : 'first') : last ? 'last' : 'middle'
  const clock = at ? new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : undefined

  // What Ngertiin records in the chat (an answer, a new owner): a muted line, never a person's post.
  if (metadata && isChannelRecord(metadata.sender) && text) return <DecisionRecord text={text} />
  // Team imports keep a historical label in the text and omit live sender metadata.
  if (!message.metadata && text.startsWith('[Imported conversation history — '))
    return (
      <div
        data-post-id={message.id}
        title={exactTime(at)}
        className="w-fit max-w-[85%] break-words rounded-xl border border-line-control px-3.5 py-2 text-sm whitespace-pre-wrap text-secondary"
      >
        {text}
      </div>
    )
  // A channel shows people and agents only; any other sender is not a post.
  if (!metadata || !speaksInChannel(metadata.sender) || (!text && !posted.any)) return null
  const { sender } = metadata
  const agentId = sender.type === 'agent' ? (metadata.sourceSessionId ?? sender.id) : null
  const open = agentId && ownAgent ? () => onOpenSession(agentId) : null
  const body = (
    <MessageResponse
      teamId={teamId}
      className="[&_p]:whitespace-pre-wrap"
      renderLink={links.renderLink}
      onLinkClick={links.onLinkClick}
    >
      {linkMentions(text, metadata.mentions)}
    </MessageResponse>
  )

  const mine = !agentId && sender.id === viewerId
  // A person's files show above their words and an agent's below, as in a conversation.
  const shown = (files: typeof posted) => (
    <ChannelFiles files={files} teamId={teamId} channelId={links.channelId} mine={mine} />
  )
  const files = shown({ ...posted, downloads: [] })
  // In the bubble it replies with; above a reply of files alone.
  const quote = metadata.replyTo && (
    <ReplyQuote reply={metadata.replyTo} mine={mine && Boolean(text)} agent={agent} teamId={teamId} />
  )
  const answered = answeredInInbox && (
    <span className="flex items-center gap-1 px-1 text-[11px] leading-4 text-tertiary">
      <Inbox size={11} aria-hidden />
      {t('Answered in Inbox')}
    </span>
  )
  const name = first && (
          <div className="cb-name flex max-w-full items-center gap-2 text-[12.5px] leading-5">
            {open ? (
              <button
                type="button"
                title={t('Open session')}
                onClick={open}
                className="truncate font-semibold hover:underline"
              >
                {sender.displayName}
              </button>
            ) : (
              <span className="truncate font-semibold">{sender.displayName}</span>
            )}
          </div>
        )
  const time = (clock || answered) && <span className="cb-clock">{answered}{clock}</span>
  const handleMenu =
    onMenu ?? (onMenuMessage ? (event: ReactMouseEvent) => onMenuMessage(message, event) : undefined)
  const handleReply =
    onReply ?? (onReplyMessage ? () => onReplyMessage(message) : undefined)
  const post = {
    'data-post-id': message.id,
    title: exactTime(at),
    onContextMenu: (event: ReactMouseEvent) => {
      if (!handleMenu || !window.getSelection()?.isCollapsed) return
      event.preventDefault()
      handleMenu(event)
    },
  }

  if (mine)
    return (
      <div className="cb cb-out chat-redesign-post group/post flex w-full items-end justify-end gap-1" data-run-first={first} style={color}>
        {handleReply && <ReplyButton onReply={handleReply} />}
        <div {...post} className="flex min-w-0 max-w-[85%] flex-col items-end gap-1 rounded-2xl">
          {!text && quote}
          {files}
          {text && (
            <div
              data-pos={position}
              className={clsx(
                'cb-bubble user-message-bubble chat-bubble-mine max-w-full px-3 py-1.5 break-words',
                last && 'cb-has-tail',
                animateIn && 't-bubble-in-mine',
              )}
            >
              {quote}
              <div className="cb-text">{body}</div>
              {time}
            </div>
          )}
          {!text && answered}
        </div>

      </div>
    )

  return (
    <div className={clsx("cb cb-in chat-redesign-post group/post flex w-full items-end gap-2", agentId && "cb-bot")} data-run-first={first} style={color}>
      <div className="w-7 shrink-0">
        {last &&
          (agentId ? (
            // Your own agent's face and name open its session.
            open ? (
              <button type="button" tabIndex={-1} onClick={open} className="rounded-full">
                <AgentAvatar agentId={agentId} avatar={agent?.avatar} avatarBackground={agent?.avatarBackground} provider={sender.agentRuntime ?? agent?.provider} size={28} />
              </button>
            ) : (
              <AgentAvatar agentId={agentId} avatar={agent?.avatar} avatarBackground={agent?.avatarBackground} provider={sender.agentRuntime ?? agent?.provider} size={28} />
            )
          ) : (
            <Avatar
              userId={sender.type === 'user' ? sender.id : undefined}
              src={trustedAvatarURL(sender.avatarURL)}
              name={sender.displayName}
              size={28}
              className="rounded-full ring-1 ring-black/5 dark:ring-white/10"
            />
          ))}
      </div>
      <div {...post} className="flex min-w-0 max-w-[85%] flex-col items-start gap-1 rounded-2xl">
        {!text && name}
        {!text && quote}
        {files}
        {text && (
          <div
            data-pos={position}
            className={clsx(
              'cb-bubble max-w-full px-3 py-1.5 break-words',
              last && 'cb-has-tail',
              animateIn && 't-bubble-in',
            )}
          >
            {name}
            {quote}
            <div className="cb-text">{body}</div>
            {time}
          </div>
        )}
        {ownAgent && message.id.startsWith('briefing-') && (
          <BriefingActions
            teamId={teamId}
            channelId={links.channelId}
            messageId={message.id}
            onOpenSession={onOpenSession}
            onOpenLink={links.onLinkClick}
          />
        )}
        {shown({ ...posted, uploads: [] })}
        {!text && answered}
      </div>
      {handleReply && <ReplyButton onReply={handleReply} />}
    </div>
  )
})

/** "Yuanlin answered: Which regions? → us-east", one muted line per question. */
function DecisionRecord({ text }: { text: string }) {
  return (
    <div className="flex flex-col py-1 pl-11 text-[12px] text-tertiary" data-decision-record="">
      {text.split('\n').map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </div>
  )
}
