import { useEffect, useRef, useState } from 'react'

import { AnswerField } from '../../components/agent/panel/AnswerField'
import { DecisionBody } from '../../components/agent/panel/ChoiceCard'
import {
  parseChoiceRequest,
  parseConnectRequest,
} from '../../components/agent/panel/connectCardModel'
import { CredentialSelectorButton } from '../../components/agent/panel/CredentialSelectorButton'
import {
  clickOptions,
  formQuestions,
  ownBody,
} from '../../components/agent/panel/decisionFormModel'
import { PixelIcon } from '../../components/agent/panel/DecisionIcon'
import { DecisionOptions, PILL } from '../../components/agent/panel/DecisionOptions'
import { DecisionTitle } from '../../components/agent/panel/DecisionTitle'
import { botChatQuestion } from '../../components/channels/botChatQuestion'
import { BotChatQuestion } from '../../components/channels/BotChatQuestions'
import { useBotCredentials } from '../../components/channels/useBotCredentials'
import { t } from '../../i18n'

import { AnswerFailure } from './AnswerFailure'
import { KeyHint } from './KeyHint'
import { QuestionSource } from './QuestionRail'
import { SnoozeMenu } from './SnoozeMenu'
import { useAnswerFailure } from './useInbox'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'

export function DecisionCard({
  home = false,
  previous,
  next,
  teamId,
  conversation,
  bot,
  request,
  keys,
  onAnswer,
  onSnooze,
  onDismiss,
  onOpenSource,
  onOpenLink,
}: {
  home?: boolean
  previous?: () => void
  next?: () => void
  teamId: string
  conversation: AgentConversation
  /** The Bot it works under, when a Bot's task asked: the Inbox lists it there. */
  bot: AgentConversation | undefined
  request: AgentInputRequest
  /** Its keys are live: 1–9 choose, Esc closes "Other…". */
  keys: boolean
  onAnswer: (answer: DecisionAnswer) => void
  onSnooze: (until: Date) => void
  onDismiss: (reason: string) => void
  onOpenSource: (source: AgentConversation) => void
  /** Opens a link in the question's text, as the conversation does. */
  onOpenLink: (href: string, beside: boolean) => boolean
}) {
  const { sessionId } = conversation
  const source = bot ?? conversation
  const canManage = Boolean(conversation.canManage) && !conversation.readOnly
  const connect = parseConnectRequest(request) !== null
  const credentials = useBotCredentials(teamId, connect && canManage ? sessionId : undefined)
  const { part, typed } = botChatQuestion(request)
  const page = request.skillImport ? null : pageChoice(part.input, typed)
  const failure = useAnswerFailure(request.id)
  const [other, setOther] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  const [reason, setReason] = useState('')

  const asides = <SnoozeMenu className={PILL} onSnooze={onSnooze} />
  const article = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!keys || other || dismissing) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.isComposing ||
        editing(event)
      )
        return
      if (event.key === 'o' && !home && typed) {
        event.preventDefault()
        article.current?.querySelector<HTMLButtonElement>('.chat-ask-other')?.click()

        return
      }
      const option = /^[1-9]$/.test(event.key)
        ? page?.keyOptions?.[Number(event.key) - 1]
        : undefined

      if (option === undefined) return
      event.preventDefault()
      onAnswer({ choices: [option] })
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keys, home, other, dismissing, page?.keyOptions, onAnswer, typed])

  return (
    <div className={home ? 'pt-2' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
      <article
        ref={article}
        className={
          home
            ? 'chat-ask decision-folder decision-home gap-1.5'
            : 'chat-ask-page mx-auto flex w-full max-w-[640px] flex-col gap-1.5 px-6 pb-10 pt-12'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <QuestionSource
            conversation={source}
            askedAt={request.askedAt}
            updatedAt={request.updatedAt}
            onOpen={() => onOpenSource(source)}
          />
          <button
            type="button"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-secondary hover:bg-state-hover hover:text-main"
            aria-label={dismissing ? t('Cancel') : t('Close question')}
            title={dismissing ? t('Cancel') : t('Close question')}
            aria-expanded={dismissing}
            onClick={() => setDismissing(!dismissing)}
          >
            <PixelIcon name="close" />
          </button>
        </div>
        {page ? (
          <>
            <DecisionTitle as={home ? 'h3' : 'h1'}>{request.question}</DecisionTitle>
            <DecisionBody text={page.body} full={!home} onLinkClick={onOpenLink} />
            <div>
              <DecisionOptions
                key={request.id}
                inlineReply={home}
                questions={page.questions}
                disabled={dismissing}
                typeable={typed}
                showDigitKeys={keys}
                onSubmit={onAnswer}
                onTyping={(open) => {
                  setOther(open)
                  if (open) setDismissing(false)
                }}
                closesWords={dismissing}
                voiceTeamId={teamId}
              >
                {asides}
              </DecisionOptions>
            </div>
            {failure && <AnswerFailure message={failure} />}
          </>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            <BotChatQuestion
              request={{ sessionId, title: conversation.title, inputRequest: request }}
              teamId={teamId}
              credentials={credentials}
              onAnswer={(answer) => onAnswer(answer)}
              onLinkClick={onOpenLink}
              fullBody
            />
            {/* The conversation's own picker, as its composer has it: a personal
                credential, or one of several, is chosen here. */}
            {credentials && (
              <div>
                <CredentialSelectorButton {...credentials} hero={false} />
              </div>
            )}
            {/* Only its owner selects a conversation's credentials; anyone else answers there. */}
            {connect && !canManage && (
              <span className="text-[12px] text-tertiary">
                {t('Only the owner of this conversation can connect this.')}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">{asides}</div>
          </div>
        )}
        {dismissing && (
          <div className="mt-4">
            <AnswerField
              text={reason}
              onText={setReason}
              onSend={onDismiss}
              onClose={() => setDismissing(false)}
              label={t('Reason (optional)')}
              // The server takes a reason of up to 1,000 characters.
              maxLength={1_000}
              action={t('Dismiss')}
              optional
            />
          </div>
        )}
        {!home && (
          <footer className="mt-4 flex items-center gap-3 text-[11.5px] text-tertiary">
            {other || dismissing ? (
              <>
                <KeyHint keys={['↵']} label={dismissing ? t('Dismiss') : t('Send')} />
                <KeyHint keys={['esc']} label={t('Close')} />
              </>
            ) : (
              <>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="decision-nav"
                    aria-label={t('Previous question')}
                    onClick={previous}
                    disabled={!previous}
                  >
                    <PixelIcon name="arrow" className="-rotate-90" />
                  </button>
                  <button
                    type="button"
                    className="decision-nav"
                    aria-label={t('Next question')}
                    onClick={next}
                    disabled={!next}
                  >
                    <PixelIcon name="arrow" className="rotate-90" />
                  </button>
                  <span className="ml-1">{t('Navigate')}</span>
                </div>
                {typed && <KeyHint keys={['O']} label={t('Reply')} />}
                {page?.keyOptions && (
                  <KeyHint
                    keys={page.keyOptions.slice(0, 2).map((_, index) => String(index + 1))}
                    label={t('Choose')}
                  />
                )}
              </>
            )}
          </footer>
        )}
      </article>
    </div>
  )
}

/**
 * A choice answered on the page, of one answer or several: its questions, the
 * body the agent wrote, and the options 1–9 choose when a click answers it.
 * Null for a secret or an integration, which keep their own card.
 */
function pageChoice(input: unknown, typed: boolean) {
  const choice = parseChoiceRequest(input)

  if (!choice) return null
  const questions = formQuestions(choice)

  if (!typed && !questions.some((q) => q.options.length > 0)) return null
  const clicked = clickOptions(questions)

  return {
    questions,
    body: ownBody(choice.body, choice.questions),
    keyOptions: clicked?.length ? clicked : undefined,
  }
}

function editing(event: KeyboardEvent) {
  const target = event.target

  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest(
        'input,textarea,select,[role="combobox"],[role="listbox"],[role="menu"],[role="dialog"]',
      ))
  )
}
