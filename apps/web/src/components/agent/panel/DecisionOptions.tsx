import { useState } from 'react'

import { t } from '../../../i18n'
import { Select } from '../../ui/decision-select'

import { AnswerField } from './AnswerField'
import { PixelIcon } from './DecisionIcon'
import { clickOptions, formAnswer, replaceAt, togglePick } from './decisionFormModel'

import type { DecisionQuestion } from './decisionFormModel'
import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { ReactNode } from 'react'

export function DecisionOptions({
  questions,
  disabled,
  typeable,
  hint,
  keyTitle,
  showDigitKeys = false,
  inlineReply = false,
  onSubmit,
  onTyping,
  voiceTeamId,
  closesWords = false,
  children,
}: {
  questions: readonly DecisionQuestion[]
  disabled: boolean
  /** It may be answered in words, with "Other…". */
  typeable: boolean
  /** Said in place of "Other…" when there is nothing to click. */
  hint?: ReactNode
  /** An option's shortcut, for a card answered by a click. */
  keyTitle?: (index: number) => string | undefined
  showDigitKeys?: boolean
  inlineReply?: boolean
  onSubmit: (answer: DecisionAnswer) => void
  onTyping?: (open: boolean) => void
  /** "Other…" may be dictated, as the Inbox, which has no composer, lets it be. */
  voiceTeamId?: string
  /** Another field took the words' place, as Dismiss's reason: "Other…" closes. */
  closesWords?: boolean
  children?: ReactNode
}) {
  const [picked, setPicked] = useState<string[][]>(() => questions.map(() => []))
  // What was typed is kept while a field is closed; only an open field answers.
  const [typed, setTyped] = useState<string[]>(() => questions.map(() => ''))
  const [focusIndex, setFocusIndex] = useState<number>()
  const [kept, setOpen] = useState(() => questions.map((q) => inlineReply && !q.options.length))
  // Put away while another field takes the words' place, and back as it was after.
  const open = kept.map((was) => was && !closesWords)
  const instant = clickOptions(questions) !== undefined
  const words = typed.map((text, index) => (open[index] ? text : ''))
  const complete = (answers: string[]) =>
    questions.every((_, index) =>
      open[index] ? Boolean(answers[index]?.trim()) : (picked[index]?.length ?? 0) > 0,
    )
  const toggleField = (index: number, value: boolean) => {
    const next = replaceAt(kept, index, value)

    setFocusIndex(value ? index : undefined)
    setOpen(next)
    onTyping?.(next.some(Boolean))
  }

  return (
    <div className="chat-ask-options flex flex-col gap-4 pt-3">
      {questions.map((q, index) => {
        const expanded = typeable && open[index]
        const reply = expanded && instant && !q.options.length
        const last = index === questions.length - 1
        const select = !instant && !q.multiSelect && q.options.length > 0
        const choose = (option: string) => {
          if (instant) return onSubmit({ choices: [option] })
          if (expanded) toggleField(index, false)
          setPicked(
            replaceAt(
              picked,
              index,
              togglePick(expanded ? [] : (picked[index] ?? []), option, q.multiSelect),
            ),
          )
        }

        return (
          <fieldset key={index} className="flex min-w-0 flex-col gap-2">
            {questions.length > 1 && (
              <legend className="mb-2 text-[13px] font-medium text-main">{q.question}</legend>
            )}
            {select ? (
              <Select
                disabled={disabled}
                label={q.question}
                options={q.options}
                value={expanded ? '' : (picked[index]?.[0] ?? '')}
                placeholder={t('Choose an option')}
                onValueChange={choose}
              />
            ) : (
              q.options.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {q.options.map((option, at) => {
                    const on = !expanded && picked[index]?.includes(option)

                    return (
                      <button
                        key={option}
                        type="button"
                        disabled={disabled}
                        role={instant ? undefined : 'checkbox'}
                        aria-checked={instant ? undefined : on}
                        className="chat-ask-option"
                        title={instant ? keyTitle?.(at) : undefined}
                        onClick={() => choose(option)}
                      >
                        {!instant && (
                          <span
                            aria-hidden
                            className={
                              on
                                ? 'chat-ask-pick bg-accent-primary text-onattention'
                                : 'chat-ask-pick'
                            }
                          >
                            {on && <PixelIcon name="check" />}
                          </span>
                        )}
                        {option}
                        {instant && showDigitKeys && at < 9 && (
                          <kbd aria-hidden className="ml-auto text-[11px] text-tertiary">
                            {at + 1}
                          </kbd>
                        )}
                      </button>
                    )
                  })}
                </div>
              )
            )}
            {expanded && (
              <div data-card-answer-field>
                <AnswerField
                  multiline={!q.options.length}
                  focusOnOpen={focusIndex === index}
                  actions={
                    reply && (
                      <>
                        {!inlineReply && (
                          <button
                            type="button"
                            className={PILL}
                            onClick={() => toggleField(index, false)}
                          >
                            {t('Cancel')}
                          </button>
                        )}
                        {children}
                      </>
                    )
                  }
                  showSend={instant}
                  text={typed[index] ?? ''}
                  onText={(text) => setTyped(replaceAt(typed, index, text))}
                  onSend={(text) => {
                    const answers = replaceAt(words, index, text)

                    if (complete(answers)) onSubmit(formAnswer(questions, picked, answers))
                  }}
                  onClose={() => toggleField(index, false)}
                  voiceTeamId={voiceTeamId}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {typeable
                ? !reply &&
                  !(expanded && inlineReply && !q.options.length) && (
                    <button
                      type="button"
                      className={PILL + ' chat-ask-other'}
                      disabled={disabled}
                      aria-expanded={expanded}
                      onClick={() => toggleField(index, !expanded)}
                    >
                      {expanded ? t('Cancel') : q.options.length ? t('Other…') : t('Reply…')}
                    </button>
                  )
                : !q.options.length && hint}
              {last && !reply && children}
              {!instant && last && (
                <button
                  type="button"
                  className="chat-ask-send ml-auto"
                  disabled={disabled || !complete(words)}
                  onClick={() => onSubmit(formAnswer(questions, picked, words))}
                >
                  {t('Send')}
                  <PixelIcon name="arrow" />
                </button>
              )}
            </div>
          </fieldset>
        )
      })}
    </div>
  )
}

export const PILL = 'chat-ask-action'
