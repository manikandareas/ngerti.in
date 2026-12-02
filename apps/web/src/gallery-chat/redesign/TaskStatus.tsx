// How a Task turn stops, and the notes between turns, for the chat gallery. Prototype only.
import clsx from 'clsx'
import { Copy } from 'lucide-react'

import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/ui/button'
import { formatResetsIn } from '../../lib/runtimeQuota'

import { BubbleIntro, GroupIcon } from './BotChrome'
import { PixelIcon } from './PixelIcon'
import {
  PX_BATTERY,
  PX_BELL,
  PX_BROKEN,
  PX_CHECK,
  PX_ERROR,
  PX_HOURGLASS,
  PX_STOP,
} from './taskGlyphs'
import './bot-bubble.css'
import './task-turn.css'

/** Why it stopped picks the frame: red when it broke, amber when waiting would fix it. */
const LOOK = {
  error: {
    glyph: PX_ERROR,
    title: 'Couldn’t run this turn',
    frame: 'tt-frame-error',
    head: 'tt-title-error',
  },
  usage: { glyph: PX_BATTERY, title: 'Out of usage', frame: '', head: 'cb-failed-title' },
  timeout: { glyph: PX_HOURGLASS, title: 'Stopped responding', frame: '', head: 'cb-failed-title' },
} as const

/**
 * The turn ended early: a pixel frame at the end of the reply with why, when usage comes
 * back, and the ways forward.
 */
export function TaskHalt({
  tone,
  text,
  resetsAt,
  onRetry,
  onSwitch,
  copyText,
}: {
  tone: keyof typeof LOOK
  text: string
  resetsAt?: string
  onRetry?: () => void
  onSwitch?: () => void
  copyText?: string
}) {
  const look = LOOK[tone]
  const resets = formatResetsIn(resetsAt)

  return (
    <div
      className={clsx('tt cb-px-frame max-w-[30rem] px-3.5 pt-2 pb-2.5', look.frame)}
      role="alert"
    >
      <div
        className={clsx(
          'flex items-center gap-1.5 text-[12.5px] font-semibold leading-5',
          look.head,
        )}
      >
        <PixelIcon rows={look.glyph} />
        {look.title}
      </div>
      <p className="mt-0.5 text-[13.5px] leading-[1.45] text-main">{text}</p>
      {resets && <p className="mt-1 text-[11.5px] text-tertiary">Usage {resets}</p>}
      {(onRetry ?? onSwitch ?? copyText) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Retry
            </Button>
          )}
          {onSwitch && (
            <Button size="sm" variant="ghost" onClick={onSwitch}>
              Switch runtime
            </Button>
          )}
          {copyText && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => void navigator.clipboard.writeText(copyText)}
            >
              <Copy className="size-3.5" />
              Details
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** You stopped the turn: the reply ends on a pixel stop, like the end of a tape. */
export function TaskStopped({ calls }: { calls: number }) {
  return (
    <div className="tt tt-tape flex items-center gap-2.5 py-1 text-[12px] text-tertiary">
      <span className="flex items-center gap-1.5">
        <PixelIcon rows={PX_STOP} size={1.6} />
        You stopped it after {calls} step{calls === 1 ? '' : 's'}
      </span>
    </div>
  )
}

/** Someone answered the agent's question elsewhere: one centered line, the answer as a key. */
export function TaskAnswered({
  by,
  question,
  answer,
  where = 'Inbox',
}: {
  by: string
  question: string
  answer: string
  where?: string
}) {
  return (
    <div className="tt flex flex-col items-center gap-1 px-6 text-center">
      <div className="flex items-center gap-1.5 text-[12px] text-secondary">
        <span className="tt-auto rounded-sm p-0.5">
          <PixelIcon rows={PX_CHECK} size={1.4} />
        </span>
        {by} answered in {where}
      </div>
      <div className="flex max-w-[28rem] flex-wrap items-center justify-center gap-1.5 text-[12.5px]">
        <span className="text-tertiary">{question}</span>
        <span className="cb-px-tile px-2 py-0.5 font-medium text-main">{answer}</span>
      </div>
    </div>
  )
}

/** The Task woke for new posts in a channel: a bell, the channel, and the post that woke it. */
export function TaskWake({
  channel,
  from,
  text,
  more = 0,
}: {
  channel: string
  from: string
  text: string
  more?: number
}) {
  return (
    <div className="tt flex flex-col items-center gap-1.5 px-6">
      <div className="flex items-center gap-1.5 text-[12px] text-secondary">
        <span className="cb-failed-title">
          <PixelIcon rows={PX_BELL} size={1.6} />
        </span>
        Woke up for new posts in
        <GroupIcon faces={[]} title={channel} size={16} />
        <span className="font-medium text-main">#{channel}</span>
      </div>
      <div className="cb-px-tile flex max-w-[24rem] items-center gap-2 px-2.5 py-1.5 text-[13px]">
        <Avatar name={from} size={20} className="rounded-full" />
        <span className="shrink-0 font-semibold text-main">{from}</span>
        <span className="min-w-0 truncate text-secondary">{text}</span>
        {more > 0 && <span className="shrink-0 text-[11.5px] text-tertiary">+{more} more</span>}
      </div>
    </div>
  )
}

/** The chat is gone or not yours: an empty pixel frame where it was, and a way to start fresh. */
export function TaskUnavailable({ onNewChat }: { onNewChat: () => void }) {
  return (
    <BubbleIntro
      icon={
        <span className="cb-px-tile grid size-16 place-items-center text-tertiary" aria-hidden>
          <PixelIcon rows={PX_BROKEN} size={4} />
        </span>
      }
      title="This chat isn’t here"
    >
      <p>It was deleted, or it belongs to someone who hasn’t shared it with you.</p>
      <div className="pt-2">
        <Button size="sm" onClick={onNewChat}>
          Start a new chat
        </Button>
      </div>
    </BubbleIntro>
  )
}
