import { X } from 'lucide-react'
import { useContext, useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { comboText } from '../../../lib/platform'
import { SnoozeMenu } from '../../../views/inbox/SnoozeMenu'
import { Button } from '../../ui/button'
import { MessageResponse } from '../MessageResponse'

import { ConnectCardContext } from './connectCardContext'
import { DecisionAnswersContext } from './decisionAnswers'
import { clickOptions, formQuestions, ownBody } from './decisionFormModel'
import { DecisionOptions, PILL } from './DecisionOptions'
import { DecisionTitle } from './DecisionTitle'
import { useDecisionKeys } from './useDecisionKeys'

import type { ConnectCardContextValue } from './connectCardContext'
import type { DecisionQuestion } from './decisionFormModel'
import type { DecisionCardRef } from './replyTarget'
import type { DecisionAnswer } from '../../../api/agent-chat-types'

export function ChoiceCard({
  toolCallId,
  category,
  question,
  body,
  options,
  multiSelect,
  questions,
  canAct,
}: {
  toolCallId: string
  category: string
  question: string
  /** What the agent wrote to decide from: context, findings, links, risks. */
  body?: string
  options: string[]
  multiSelect?: boolean
  /** Related questions answered together; `question` is their headline. */
  questions?: DecisionQuestion[]
  /** The viewer may answer this question. */
  canAct: boolean
}) {
  const ctx = useContext(ConnectCardContext)
  // What the server recorded when it woke the agent with the answer, read from the transcript.
  const recorded = useContext(DecisionAnswersContext).get(toolCallId)?.option
  const card = { toolCallId, question, options }
  const { chosen, failed, submit } = useSubmit(ctx, card, recorded)
  const [dismissed, setDismissed] = useState<'no' | 'sending' | 'yes'>('no')
  const interactive = Boolean(ctx?.answer) && canAct && !chosen && dismissed !== 'yes'
  const typeable = interactive && category !== 'credential'
  const form = formQuestions({ question, options, multiSelect, questions })
  // One question with one answer is answered by a click, so its keys choose.
  const clicked = clickOptions(form)
  const live = interactive && form.some((q) => q.options.length > 0)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const choose = (option: string) => submit({ choices: [option] })
  const act = useDecisionKeys(cardRef, live, (key) => {
    // Picked options are sent with Send, so a key never answers them.
    const option = key.kind === 'option' ? clicked?.[key.index] : undefined

    if (option === undefined) return false

    return choose(option)
  })
  const asides = interactive && (
    <>
      {ctx?.snooze && (
        <SnoozeMenu className={PILL} onSnooze={(until) => ctx.snooze?.(card, until)} />
      )}
      {ctx?.dismiss && (
        <Button
          variant="secondary"
          size="sm"
          className={PILL}
          disabled={dismissed === 'sending'}
          onClick={() => {
            setDismissed('sending')
            void ctx.dismiss?.(card).then((ok) => setDismissed(ok ? 'yes' : 'no'))
          }}
        >
          <X aria-hidden className="size-3.5" />
          {t('Dismiss')}
        </Button>
      )}
    </>
  )

  return (
    <div
      ref={cardRef}
      data-decision-card={live ? '' : undefined}
      data-tool-call-id={toolCallId}
      data-decision-question={question}
      data-decision-options={JSON.stringify(options)}
      className="chat-ask decision-folder"
    >
      {ctx?.source && <div className="pb-1.5">{ctx.source}</div>}
      <DecisionTitle>{question}</DecisionTitle>
      <DecisionBody
        text={ownBody(body, questions)}
        full={ctx?.fullBody}
        onLinkClick={ctx?.onLinkClick}
      />
      <AnswerStatus recorded={recorded} failed={failed} dismissed={dismissed === 'yes'} />
      {!chosen && (
        <DecisionOptions
          inlineReply
          questions={form}
          disabled={!interactive}
          typeable={typeable}
          hint={
            canAct && (
              <span className="text-[12px] text-tertiary">{t('Reply below to answer.')}</span>
            )
          }
          keyTitle={(index) => (index < 9 ? comboText(`mod+alt+${String(index + 1)}`) : undefined)}
          onSubmit={(answer) => act(() => submit(answer))}
        >
          {asides}
        </DecisionOptions>
      )}
    </div>
  )
}

/**
 * Sends a card's answer: the card goes quiet at once, and is live again with
 * an error if the server refuses it or it could not be sent.
 */
function useSubmit(
  ctx: ConnectCardContextValue | null,
  card: DecisionCardRef,
  recorded: string | undefined,
) {
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)
  const submit = (answer: DecisionAnswer) => {
    const taken = ctx?.answer?.(answer, card)

    if (taken === false) return false
    setSent(true)
    setFailed(false)
    void Promise.resolve(taken).then((ok) => {
      if (ok !== false) return
      setSent(false)
      setFailed(true)
    })

    return true
  }

  return { chosen: sent || recorded !== undefined, failed, submit }
}

/** What answered the card, that it was dismissed, or that its answer was not taken. */
function AnswerStatus({
  recorded,
  failed,
  dismissed,
}: {
  recorded: string | undefined
  failed: boolean
  dismissed: boolean
}) {
  if (recorded)
    return (
      <div className="mt-2 text-[12.5px] text-secondary">
        {t('Answered: {answer}', { answer: recorded })}
      </div>
    )

  if (dismissed)
    return (
      <div className="mt-2 text-[12.5px] text-secondary">
        {t('Dismissed. It carries on without an answer.')}
      </div>
    )

  return failed ? (
    <div className="mt-2 text-[12px] text-status-danger">{t('Could not send your answer')}</div>
  ) : null
}

/** Keep actions in view while long descriptions scroll. Inbox uses the page scroll. */
export function DecisionBody({
  text,
  full = false,
  onLinkClick,
}: {
  text: string | undefined
  full?: boolean
  onLinkClick?: (href: string, beside: boolean) => boolean
}) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const viewport = ref.current
    const content = viewport?.firstElementChild

    if (!viewport || !content || full) return
    const update = () => {
      const { scrollTop, scrollHeight, clientHeight } = viewport
      const remaining = scrollHeight - clientHeight - scrollTop

      viewport.toggleAttribute('data-above', scrollTop > 1)
      viewport.toggleAttribute('data-below', remaining > 1)
      viewport.tabIndex = scrollHeight > clientHeight + 1 ? 0 : -1
    }
    const observer = new window.ResizeObserver(update)

    observer.observe(viewport)
    observer.observe(content)
    viewport.addEventListener('scroll', update)
    update()

    return () => {
      viewport.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [text, full])

  if (!text) return null

  return (
    <div className="relative mt-1.5">
      <div
        ref={ref}
        className={full ? undefined : 'max-h-[154px] overflow-y-auto scrollbar-thin'}
        aria-label={full ? undefined : t('Question details')}
        role={full ? undefined : 'group'}
      >
        <MessageResponse
          className="selectable text-[13.5px] leading-[22px] text-secondary"
          streaming={false}
          onLinkClick={onLinkClick}
        >
          {text}
        </MessageResponse>
      </div>
      {!full && (
        <>
          <span aria-hidden className="decision-edge decision-edge-top" />
          <span aria-hidden className="decision-edge decision-edge-bottom" />
        </>
      )}
    </div>
  )
}
