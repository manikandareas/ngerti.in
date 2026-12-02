// What a Task asks of you, for the chat gallery: a decision or a secret, each in a pixel
// frame of its own color. Prototype only: answers stay in the card.
/* eslint-disable sonarjs/no-nested-functions -- standalone design gallery prototype */
import clsx from 'clsx'
import { Lock } from 'lucide-react'
import { useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'

import { PixelIcon } from './PixelIcon'
import { PX_ASK, PX_CHECK, PX_KEY } from './taskGlyphs'
import './bot-bubble.css'
import './task-turn.css'

import type { ReactNode } from 'react'

function Frame({
  tone,
  glyph,
  label,
  children,
}: {
  tone: 'ask' | 'secret'
  glyph: string[]
  label: string
  children: ReactNode
}) {
  return (
    <div className={clsx('tt cb-px-frame max-w-[30rem] px-4 pt-2.5 pb-3', `tt-frame-${tone}`)}>
      <div
        className={clsx(
          'flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide',
          `tt-title-${tone}`,
        )}
      >
        <PixelIcon rows={glyph} />
        {label}
      </div>
      {children}
    </div>
  )
}

/** Once answered, the card folds to one line saying what was chosen. */
function Answered({
  question,
  answer,
  onUndo,
}: {
  question: string
  answer: string
  onUndo: () => void
}) {
  return (
    <div className="tt flex max-w-[30rem] items-center gap-2 py-1 text-[13px]">
      <span className="tt-title-ask">
        <PixelIcon rows={PX_CHECK} />
      </span>
      <span className="min-w-0 truncate text-tertiary">{question}</span>
      <span className="shrink-0 font-medium text-main">{answer}</span>
      <button
        type="button"
        onClick={onUndo}
        className="ml-auto shrink-0 text-[11.5px] text-tertiary hover:text-secondary"
      >
        Change
      </button>
    </div>
  )
}

/**
 * A decision the agent waits on. One choice: the first answer is the primary button.
 * Several: each answer toggles a pixel checkbox, and Send says how many.
 */
export function TaskChoice({
  question,
  body,
  options,
  multiSelect = false,
  onAnswer,
}: {
  question: string
  body?: string
  options: string[]
  multiSelect?: boolean
  /** Told the answer as the card folds; the gallery's own demos leave it out. */
  onAnswer?: (answer: string) => void
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [answer, setAnswerState] = useState<string>()
  const setAnswer = (value: string | undefined) => {
    setAnswerState(value)
    if (value) onAnswer?.(value)
  }

  if (answer)
    return <Answered question={question} answer={answer} onUndo={() => setAnswer(undefined)} />

  return (
    <Frame tone="ask" glyph={PX_ASK} label={multiSelect ? 'Pick any' : 'Needs your call'}>
      <p className="mt-1.5 text-[14.5px] font-semibold leading-snug text-main">{question}</p>
      {body && (
        <div className="mt-0.5 text-[13px] text-secondary">
          <MessageResponse>{body}</MessageResponse>
        </div>
      )}
      {multiSelect ? (
        <>
          <div className="mt-2.5 flex flex-col gap-1">
            {options.map((option) => {
              const on = picked.includes(option)

              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setPicked((all) => (on ? all.filter((o) => o !== option) : [...all, option]))
                  }
                  className="tt-option flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-main"
                >
                  <span className="tt-check">{on && <PixelIcon rows={PX_CHECK} size={1.4} />}</span>
                  {option}
                </button>
              )
            })}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <Button
              size="sm"
              disabled={picked.length === 0}
              onClick={() => setAnswer(picked.join(', '))}
            >
              Send{picked.length > 0 && ` ${String(picked.length)}`}
            </Button>
            <span className="text-[11.5px] text-tertiary">or type your own in the composer</span>
          </div>
        </>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {options.map((option, i) => (
            <Button
              key={option}
              size="sm"
              variant={i === 0 ? 'primary' : 'secondary'}
              onClick={() => setAnswer(option)}
            >
              {option}
            </Button>
          ))}
        </div>
      )}
    </Frame>
  )
}

/** A secret the agent needs: typed here, saved to the team's vault, never shown in the chat. */
export function TaskSecret({
  name,
  reason,
  agent,
  onSave,
}: {
  name: string
  reason: string
  agent: string
  onSave?: () => void
}) {
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState(false)

  if (saved)
    return (
      <div className="tt flex items-center gap-2 py-1 text-[13px]">
        <span className="tt-title-secret">
          <PixelIcon rows={PX_KEY} />
        </span>
        <code className="font-mono text-[12.5px] text-main">{name}</code>
        <span className="text-tertiary">saved to the vault</span>
        <button
          type="button"
          onClick={() => setSaved(false)}
          className="ml-auto text-[11.5px] text-tertiary hover:text-secondary"
        >
          Replace
        </button>
      </div>
    )

  return (
    <Frame tone="secret" glyph={PX_KEY} label="Secret needed">
      <code className="mt-1.5 block font-mono text-[14px] font-semibold text-main">{name}</code>
      <p className="mt-0.5 text-[13px] text-secondary">{reason}</p>
      <form
        className="mt-2.5 flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!value) return
          setSaved(true)
          onSave?.()
        }}
      >
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-surface-primary px-2.5 shadow-[inset_0_0_0_1px_rgb(var(--color-line-control))]">
          <Lock className="size-3.5 shrink-0 text-tertiary" aria-hidden />
          <input
            type="password"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Paste the value"
            aria-label={name}
            className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-main outline-none placeholder:font-sans placeholder:text-tertiary"
          />
        </label>
        <Button size="sm" type="submit" disabled={!value}>
          Save
        </Button>
      </form>
      <p className="mt-1.5 text-[11.5px] text-tertiary">
        Encrypted in the vault. {agent} reads it as <code className="font-mono">${name}</code>,
        never the value.
      </p>
    </Frame>
  )
}
