// Redesigned chat bubbles for the chat gallery. Prototype only: not wired into the app.
import clsx from 'clsx'
import { Inbox } from 'lucide-react'

import './bot-bubble.css'
import { MessageResponse } from '../../components/agent/MessageResponse'
import { jumpTo } from '../../components/agent/panel/jumpTo'
import { TimelineEventLine } from '../../components/agent/panel/TimelineEventLine'
import { Avatar } from '../../components/Avatar'

import { AVATAR, tint } from './bubbleTint'
import { PixelAvatar } from './PixelAvatar'
import { PixelIcon } from './PixelIcon'

import type { AgentTimelineEvent } from '../../api/agent-types'
import type { AgentProvider } from '../../types/runtime'
import type { CSSProperties, ReactNode } from 'react'

export type BubbleBot = {
  id: string
  name: string
  /** One of the Bot avatar tints (`peach`, `sky`, …); `none` falls back to slate. */
  background: string
  avatar?: string
  provider?: AgentProvider
}

/** Who posted a run: a Bot, another person, or the viewer. */
export type BubbleSender =
  { kind: 'bot'; bot: BubbleBot } | { kind: 'person'; id: string; name: string } | { kind: 'me' }

/** The post a reply answers, quoted at the top of the reply's bubble. */
export type BubbleReply = { id?: string; author: BubbleSender; text: string }

export type BubblePost = {
  id: string
  text: string
  at: number
  replyTo?: BubbleReply
  /** Given as an answer in the Inbox, not typed in the chat. */
  answeredInInbox?: boolean
}

type Position = 'single' | 'first' | 'middle' | 'last'

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function position(index: number, count: number): Position {
  if (count === 1) return 'single'
  if (index === 0) return 'first'

  return index === count - 1 ? 'last' : 'middle'
}

function Tail() {
  return (
    <svg className="cb-tail" width={9} height={16} viewBox="0 0 9 16" aria-hidden>
      <path d="M9 0C9 8 6.5 13 0 16H9V0Z" />
    </svg>
  )
}

/** The quoted post on one line, name and text side by side, in its author's color; a click goes there. */
function Quote({ reply }: { reply: BubbleReply }) {
  const { id, author } = reply

  return (
    <button
      type="button"
      title={reply.text}
      disabled={!id}
      onClick={() => id && jumpTo(id)}
      className="cb-quote my-0.5 flex w-full max-w-[18rem] items-baseline gap-1.5 py-0.5 pr-1 pl-2 text-left text-[12.5px] leading-[17px]"
      style={tint(author.kind === 'bot' ? author.bot.background : 'slate')}
    >
      <span className="cb-quote-name shrink-0 font-semibold">{senderName(author) ?? 'You'}</span>
      <span className="min-w-0 truncate opacity-75">{reply.text}</span>
    </button>
  )
}

export function Bubble({
  id,
  pos,
  name,
  replyTo,
  inbox = false,
  at,
  fresh,
  mine,
  children,
}: {
  id: string
  pos: Position
  /** Shown in the run's first bubble, in the sender's color. */
  name?: string
  replyTo?: BubbleReply
  inbox?: boolean
  at: number
  fresh: boolean
  mine: boolean
  children: ReactNode
}) {
  const tail = pos === 'single' || pos === 'last'

  return (
    <div
      data-post-id={id}
      data-pos={pos === 'single' ? undefined : pos}
      // Room on the last line for the longer meta.
      style={inbox ? ({ '--cb-time-room': '6.6rem' } as CSSProperties) : undefined}
      className={clsx(
        'cb-bubble max-w-full px-3 py-1.5 break-words',
        tail && 'cb-has-tail',
        fresh && 'cb-fresh',
        // The viewer's own bubble keeps today's colors.
        mine && 'user-message-bubble chat-bubble-mine',
      )}
    >
      {tail && <Tail />}
      {name && <div className="cb-name text-[12.5px] font-semibold leading-5">{name}</div>}
      {replyTo && <Quote reply={replyTo} />}
      <div className="cb-text">{children}</div>
      <span
        className={clsx(
          'absolute bottom-1 right-3 flex items-center gap-1 text-[11px] leading-4',
          mine ? 'opacity-70' : 'text-tertiary',
        )}
      >
        {/* Where it was answered sits with the time, as Telegram puts "edited". */}
        {inbox && (
          <span className="flex items-center gap-1" title="Answered in Inbox">
            <Inbox size={11} aria-hidden />
            Inbox ·
          </span>
        )}
        {time(at)}
      </span>
    </div>
  )
}

/** Your own bubbles carry no name. */
function senderName(sender: BubbleSender): string | undefined {
  if (sender.kind === 'bot') return sender.bot.name
  if (sender.kind === 'person') return sender.name

  return undefined
}

export function Face({ sender }: { sender: BubbleSender }) {
  if (sender.kind === 'bot')
    return (
      <PixelAvatar
        id={sender.bot.id}
        avatar={sender.bot.avatar}
        background={sender.bot.background}
        provider={sender.bot.provider}
        size={AVATAR}
      />
    )
  if (sender.kind === 'person')
    return <Avatar name={sender.name} size={AVATAR} className="rounded-full" />

  return null
}

/**
 * Consecutive posts from one sender: one block of bubbles, the name in the first, the
 * face beside the last, as Telegram and WhatsApp group them.
 */
export function BubbleRun({
  sender,
  posts,
  fresh = false,
  teamId,
  onReply,
}: {
  sender: BubbleSender
  posts: BubblePost[]
  /** A reply key beside each bubble while the pointer is over it. */
  onReply?: (post: BubblePost) => void
  /** Arrived while the chat was open: the bubbles grow in. */
  fresh?: boolean
  teamId?: string
}) {
  const mine = sender.kind === 'me'
  const name = senderName(sender)

  return (
    <div
      className={clsx(
        'cb flex items-end gap-2',
        mine ? 'cb-out justify-end pl-12' : 'cb-in pr-12',
        sender.kind === 'bot' && 'cb-bot',
      )}
      style={tint(sender.kind === 'bot' ? sender.bot.background : 'slate')}
    >
      {!mine && (
        <span className="shrink-0" style={{ width: AVATAR }}>
          <Face sender={sender} />
        </span>
      )}
      <div className={clsx('flex min-w-0 flex-col gap-0.5', mine ? 'items-end' : 'items-start')}>
        {posts.map((post, index) => (
          <div
            key={post.id}
            className={clsx(
              'group/post flex max-w-full items-center gap-1',
              mine && 'flex-row-reverse',
            )}
          >
            <Bubble
              id={post.id}
              replyTo={post.replyTo}
              pos={position(index, posts.length)}
              name={index === 0 ? name : undefined}
              inbox={post.answeredInInbox}
              at={post.at}
              fresh={fresh}
              mine={mine}
            >
              <MessageResponse teamId={teamId}>{post.text}</MessageResponse>
            </Bubble>
            {onReply && <ReplyKey onClick={() => onReply(post)} />}
          </div>
        ))}
      </div>
    </div>
  )
}

const PIXEL_REPLY = ['..#....', '.##....', '######.', '.##...#', '..#...#', '......#']

/** Beside a bubble while the pointer is over it, as a chat app offers Reply. */
function ReplyKey({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      title="Reply"
      aria-label="Reply"
      onClick={onClick}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-tertiary opacity-0 transition-opacity group-hover/post:opacity-100 hover:bg-state-hover hover:text-main focus-visible:opacity-100"
    >
      <PixelIcon rows={PIXEL_REPLY} />
    </button>
  )
}

/** The Bot is writing: its face, and three dots bouncing in its bubble. */
export function BubbleTyping({ bot }: { bot: BubbleBot }) {
  return (
    <div className="cb cb-in cb-bot flex items-end gap-2" style={tint(bot.background)}>
      <span className="shrink-0" style={{ width: AVATAR }}>
        <Face sender={{ kind: 'bot', bot }} />
      </span>
      <div className="cb-bubble cb-has-tail px-4 py-3">
        <Tail />
        <span
          className="flex h-4 items-center gap-1"
          role="status"
          aria-label={`${bot.name} is writing`}
        >
          <span className="cb-dot" />
          <span className="cb-dot" />
          <span className="cb-dot" />
        </span>
      </div>
    </div>
  )
}

/** A change in the chat (someone added, a setting changed): one centered line between the bubbles, as a service message. */
export function BubbleEvent({ event, teamId }: { event: AgentTimelineEvent; teamId?: string }) {
  return (
    <div className="flex justify-center px-6">
      <div className="cb-event max-w-[28rem]">
        <TimelineEventLine event={event} teamId={teamId} />
      </div>
    </div>
  )
}
