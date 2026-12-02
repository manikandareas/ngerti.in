// A Bot's question in its chat, for the chat gallery. Prototype only: not wired into the app.
import clsx from 'clsx'
import { useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'

import { Bubble, Face } from './BotBubble'
import { AVATAR, tint } from './bubbleTint'

import type { BubbleBot } from './BotBubble'

/**
 * The question is the Bot's own bubble; its answers hang beneath it as buttons, as a
 * chat app's inline keyboard does. "Other…" opens a line to type in. Once answered,
 * the buttons go: the reply below carries the answer.
 */
export function BubbleQuestion({
  id,
  bot,
  question,
  body,
  options,
  at,
  answer,
  onAnswer,
  onSnooze,
  onDismiss,
}: {
  id: string
  bot: BubbleBot
  question: string
  body?: string
  options: string[]
  at: number
  /** Given already: the buttons are gone. */
  answer?: string
  onAnswer: (answer: string) => void
  onSnooze?: () => void
  onDismiss?: () => void
}) {
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const send = () => {
    if (!draft.trim()) return
    onAnswer(draft.trim())
    setTyping(false)
    setDraft('')
  }

  return (
    <div
      className="cb cb-in cb-bot grid grid-cols-[auto_fit-content(100%)] justify-start gap-x-2 pr-12"
      style={tint(bot.background)}
    >
      <span className="self-end" style={{ width: AVATAR }}>
        <Face sender={{ kind: 'bot', bot }} />
      </span>
      <div className="flex min-w-0 flex-col items-start">
        <Bubble id={id} pos="single" name={bot.name} at={at} fresh={false} mine={false}>
          <p className="text-[14px] font-semibold leading-[1.45]">{question}</p>
          {body && <MessageResponse>{body}</MessageResponse>}
        </Bubble>
      </div>
      {/* w-0 min-w-full: as wide as the bubble, never widening it. */}
      <div className="col-start-2 mt-1 flex w-0 min-w-full flex-col gap-1">
        {!answer && typing && (
          <form
            className="cb-key flex items-center gap-1 rounded-xl p-1"
            onSubmit={(event) => {
              event.preventDefault()
              send()
            }}
          >
            <input
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setTyping(false)}
              placeholder="Your answer"
              aria-label={`Answer ${bot.name}`}
              className="min-w-0 flex-1 bg-transparent px-2 py-1 text-[13px] text-main outline-none placeholder:text-tertiary"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className="rounded-lg px-2.5 py-1 text-[12.5px] font-medium text-main hover:bg-state-hover disabled:opacity-40"
            >
              Send
            </button>
          </form>
        )}
        {!answer && !typing && (
          <>
            <div className="flex flex-wrap gap-1">
              {options.map((option) => (
                <KeyButton key={option} onClick={() => onAnswer(option)}>
                  {option}
                </KeyButton>
              ))}
              <KeyButton subtle onClick={() => setTyping(true)}>
                Other…
              </KeyButton>
            </div>
            {(onSnooze ?? onDismiss) && (
              <div className="flex gap-3 px-1 text-[11.5px] text-tertiary">
                {onSnooze && (
                  <button type="button" className="hover:text-secondary" onClick={onSnooze}>
                    Snooze
                  </button>
                )}
                {onDismiss && (
                  <button type="button" className="hover:text-secondary" onClick={onDismiss}>
                    Dismiss
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function KeyButton({
  subtle = false,
  onClick,
  children,
}: {
  subtle?: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'cb-key min-w-[5.5rem] flex-1 rounded-xl px-3 py-1.5 text-[13px] font-medium',
        subtle ? 'text-secondary' : 'text-main',
      )}
    >
      {children}
    </button>
  )
}
