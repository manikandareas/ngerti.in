// What an agent asks of you, for the chat gallery: one "ask" used alike in the Inbox, a Bot's
// chat and a Task's reply, drawn as a command-line prompt: `?`, a ❯ cursor, [x] picks.
// No fill, no bubble. Prototype only: answers stay here.
/* eslint-disable max-lines -- standalone design gallery prototype */
import clsx from 'clsx'
import { useEffect, useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'

import type { AgentInputRequest } from '../../api/agent-types'

export type AskRequest = Pick<
  AgentInputRequest,
  | 'category'
  | 'question'
  | 'body'
  | 'options'
  | 'multiSelect'
  | 'questions'
  | 'secretName'
  | 'fields'
  | 'site'
  | 'providers'
>

/** The message the question answers to, quoted above it as a comment. */
export type AskContext = { author: string; text: string }

type Kind = 'choice' | 'many' | 'text' | 'secret' | 'fields' | 'connect'

const PROVIDER_NAME: Record<string, string> = { github: 'GitHub', linear: 'Linear', jira: 'Jira' }
/** The prompt type after the question, as a CLI prompt library names it. */
const LABEL: Record<Kind, string> = {
  choice: 'select',
  many: 'multiselect',
  text: 'input',
  secret: 'password',
  fields: 'login',
  connect: 'connect',
}

/**
 * `page` is the Inbox's headline size; `inline` sits in a conversation's flow.
 * `keys`: 1–9 pick an answer, for the one question the page has open.
 */
export function AskLine({
  request,
  agent,
  context,
  size = 'inline',
  keys = false,
  onAnswer,
  onSnooze,
  onDismiss,
}: {
  request: AskRequest
  agent: string
  context?: AskContext
  size?: 'page' | 'inline'
  keys?: boolean
  onAnswer?: (answer: string) => void
  onSnooze?: () => void
  onDismiss?: () => void
}) {
  const [answer, setAnswer] = useState<string>()
  const answerWith = (value: string) => {
    setAnswer(value)
    onAnswer?.(value)
  }
  const kind = askKind(request)
  const secret = kind === 'secret' || kind === 'fields'

  if (answer)
    return (
      <div className="flex min-w-0 max-w-[34rem] items-baseline gap-2 py-0.5 font-mono text-[12.5px]">
        <span className="shrink-0 text-success">✔</span>
        <span className="min-w-0 truncate text-tertiary">{request.question}</span>
        <span className="shrink-0 text-tertiary">›</span>
        <span className="shrink-0 text-link">{answer}</span>
        <button
          type="button"
          onClick={() => setAnswer(undefined)}
          className="ml-auto shrink-0 text-[11.5px] text-tertiary hover:text-secondary"
        >
          change
        </button>
      </div>
    )

  return (
    <section className="flex min-w-0 max-w-[34rem] flex-col font-mono text-[12.5px]">
      {context && (
        <p className="mb-1 truncate text-tertiary">
          # {context.author}: “{context.text}”
        </p>
      )}
      <p className={clsx('leading-6 text-main', size === 'page' && 'text-[14px]')}>
        <span className="text-success">?</span>{' '}
        <span className="font-semibold">
          {secret ? (kind === 'fields' ? request.site : request.secretName) : request.question}
        </span>{' '}
        <span className="text-tertiary">({LABEL[kind]})</span>
      </p>
      <div className="pl-3.5">
        {secret && <p className="text-secondary">{request.question}</p>}
        {request.body && (
          <div className="mt-1 font-sans text-[13px] text-secondary">
            <MessageResponse>{request.body}</MessageResponse>
          </div>
        )}
        <div className="mt-3">
          {(kind === 'choice' || kind === 'many') && (
            <Choices request={request} keys={keys} onAnswer={answerWith} />
          )}
          {kind === 'text' && <Prompt onSend={answerWith} />}
          {kind === 'secret' && (
            <SecretInput
              name={request.secretName ?? 'SECRET'}
              agent={agent}
              onSave={() => answerWith('saved to the vault')}
            />
          )}
          {kind === 'fields' && (
            <FieldsInput
              fields={request.fields ?? []}
              site={request.site ?? ''}
              onSave={() => answerWith(`sent to ${request.site ?? 'the site'}`)}
            />
          )}
          {kind === 'connect' && (
            <Options
              options={(request.providers ?? []).map((id) => `connect ${PROVIDER_NAME[id] ?? id}`)}
              numbered={false}
              many={false}
              connect
              isOn={() => false}
              onPick={(option) => answerWith(`${option.replace('connect ', '')} connected`)}
            />
          )}
        </div>
        {(onSnooze ?? onDismiss) && (
          <div className="mt-3 flex gap-3 text-[11.5px] text-tertiary">
            {onSnooze && (
              <button type="button" className="hover:text-secondary" onClick={onSnooze}>
                snooze 1h
              </button>
            )}
            {onDismiss && (
              <button type="button" className="hover:text-secondary" onClick={onDismiss}>
                dismiss
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function askKind(request: AskRequest): Kind {
  if (request.category === 'credential') return request.fields?.length ? 'fields' : 'secret'
  if (request.category === 'integration') return 'connect'
  if (request.questions?.length) return 'many'
  if (request.options?.length) return request.multiSelect ? 'many' : 'choice'

  return 'text'
}

/**
 * One question, or several answered together. A lone single choice answers on pick;
 * otherwise picks are marked and Send answers them all. "Other…" types an answer instead.
 */
function Choices({
  request,
  keys,
  onAnswer,
}: {
  request: AskRequest
  keys: boolean
  onAnswer: (answer: string) => void
}) {
  const questions = request.questions?.length
    ? request.questions
    : [{ question: request.question, options: request.options, multiSelect: request.multiSelect }]
  const lone = questions.length === 1 && !questions[0].multiSelect
  const [picks, setPicks] = useState<string[][]>(() => questions.map(() => []))
  const [other, setOther] = useState(false)
  const complete = picks.every((p) => p.length > 0)
  const loneOptions = lone ? questions[0].options : undefined

  const pick = (q: number, option: string) => {
    if (lone) {
      onAnswer(option)

      return
    }
    setPicks(
      picks.map((p, i) => {
        if (i !== q) return p
        if (!questions[q].multiSelect) return [option]

        return p.includes(option) ? p.filter((o) => o !== option) : [...p, option]
      }),
    )
  }

  useEffect(() => {
    if (!keys || other || !loneOptions) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null

      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return
      const option = /^[1-9]$/.test(event.key) ? loneOptions[Number(event.key) - 1] : undefined

      if (option) onAnswer(option)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keys, other, loneOptions, onAnswer])

  return (
    <div className="flex flex-col gap-4">
      {questions.map((q, qi) => (
        <div key={q.question}>
          {questions.length > 1 && <p className="mb-1.5 text-main">› {q.question}</p>}
          <Options
            options={q.options ?? []}
            numbered={lone}
            many={q.multiSelect === true}
            isOn={(option) => picks[qi].includes(option)}
            onPick={(option) => pick(qi, option)}
          />
        </div>
      ))}
      {other ? (
        <Prompt autoFocus onSend={onAnswer} onClose={() => setOther(false)} />
      ) : (
        <div className="flex items-center gap-4 text-[12.5px]">
          {!lone && (
            <button
              type="button"
              disabled={!complete}
              onClick={() => onAnswer(picks.map((p) => p.join(', ')).join(' · '))}
              className="font-medium text-link disabled:text-tertiary"
            >
              [enter] send
            </button>
          )}
          <button
            type="button"
            onClick={() => setOther(true)}
            className="text-tertiary hover:text-secondary"
          >
            [o] other…
          </button>
        </div>
      )}
    </div>
  )
}

/** The answers as prompt lines: ❯ on the one the cursor is on, the first until hovered. */
function Options({
  options,
  numbered,
  many,
  connect = false,
  isOn,
  onPick,
}: {
  options: string[]
  numbered: boolean
  many: boolean
  connect?: boolean
  isOn: (option: string) => boolean
  onPick: (option: string) => void
}) {
  const [at, setAt] = useState(0)
  const radio = !many && !numbered && !connect

  return (
    <div className="flex flex-col">
      {options.map((option, i) => {
        const here = i === at

        return (
          <button
            key={option}
            type="button"
            aria-pressed={isOn(option)}
            onMouseEnter={() => setAt(i)}
            onFocus={() => setAt(i)}
            onClick={() => onPick(option)}
            className={clsx(
              'flex h-6 items-center gap-2 text-left outline-none',
              here ? 'text-link' : 'text-secondary',
            )}
          >
            <span className="w-3 shrink-0">{here ? '❯' : ''}</span>
            {/* Inside a form, a pick shows: [x] for any number, (•) for one. */}
            {many && <span>{isOn(option) ? '[x]' : '[ ]'}</span>}
            {radio && <span>{isOn(option) ? '(•)' : '( )'}</span>}
            <span>{option}</span>
            {numbered && <span className="text-tertiary">({i + 1})</span>}
          </button>
        )
      })}
    </div>
  )
}

/** A line to type on after a ❯; Enter sends, Esc closes. */
function Prompt({
  autoFocus = false,
  onSend,
  onClose,
}: {
  autoFocus?: boolean
  onSend: (text: string) => void
  onClose?: () => void
}) {
  const [text, setText] = useState('')

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) onSend(text.trim())
      }}
    >
      <span className="text-link">❯</span>
      <input
        autoFocus={autoFocus}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && onClose?.()}
        placeholder="type your answer"
        aria-label="Your answer"
        className="h-8 min-w-0 flex-1 bg-transparent font-mono text-main outline-none placeholder:text-tertiary"
      />
      <button
        type="submit"
        disabled={!text.trim()}
        className="text-[12.5px] font-medium text-link disabled:text-tertiary"
      >
        [enter]
      </button>
    </form>
  )
}

function SecretInput({ name, agent, onSave }: { name: string; agent: string; onSave: () => void }) {
  const [value, setValue] = useState('')

  return (
    <>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (value) onSave()
        }}
      >
        <span className="text-link">❯</span>
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="paste the value"
          aria-label={name}
          className="h-8 min-w-0 flex-1 bg-transparent font-mono text-main outline-none placeholder:text-tertiary"
        />
        <button
          type="submit"
          disabled={!value}
          className="text-[12.5px] font-medium text-link disabled:text-tertiary"
        >
          [enter]
        </button>
      </form>
      <p className="mt-1 text-[11.5px] text-tertiary">
        # kept in the vault. {agent} reads ${name}, never the value.
      </p>
    </>
  )
}

function FieldsInput({
  fields,
  site,
  onSave,
}: {
  fields: { name: string; label: string }[]
  site: string
  onSave: () => void
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const filled = fields.every((f) => values[f.name])

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (filled) onSave()
      }}
    >
      {fields.map((field) => (
        <label key={field.name} className="flex items-center gap-2">
          <span className="w-20 shrink-0 text-tertiary">{field.name}:</span>
          <input
            type={/pass/i.test(field.name) ? 'password' : 'text'}
            autoComplete="off"
            value={values[field.name] ?? ''}
            aria-label={field.label}
            onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
            className="h-8 min-w-0 flex-1 bg-transparent font-mono text-main outline-none"
          />
        </label>
      ))}
      <div className="mt-1 flex items-center gap-3">
        <span className="flex-1 text-[11.5px] text-tertiary">
          # entered on {site}, never shown in the chat.
        </span>
        <button
          type="submit"
          disabled={!filled}
          className="text-[12.5px] font-medium text-link disabled:text-tertiary"
        >
          [enter] send
        </button>
      </div>
    </form>
  )
}
