import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'

import { useSecondClock } from '../../../hooks/useSecondClock'
import { useTextSwap } from '../../../hooks/useTextSwap'
import { t } from '../../../i18n'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { AgentAvatar } from '../AgentAvatar'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { isRoutineActivity, failedOutput } from './activity'
import { useRowDisclosure } from './rowDisclosure'
import { formatWorkDuration } from './streamText'

import type { Part, ToolPart } from './parts'
import type { AgentProvider } from '../../../types/runtime'
import type { ReactNode } from 'react'

export const disclosureControlClass =
  '-mx-1.5 rounded-md px-1.5 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus'

/**
 * Extended thinking: a shimmer line while the model is mid-
 * thought, a folded "Thinking" disclosure once the block is complete —
 * same visual language as the journal panel's Reasoning fold.
 */
export function ThinkingPartView({ text, live }: { text: string; live: boolean }) {
  // While mid-thought the bottom-of-transcript status row already shows
  // "Thinking… {Ns}" (with a timer) for this same reasoning step, so an inline
  // live "Thinking" here just stacked a second, timer-less duplicate on top of
  // it. Render only the folded disclosure once the block is complete.
  if (live) return null
  if (!text.trim()) return null

  return (
    <Collapsible.Root className="tt">
      <Collapsible.Trigger
        className={clsx(
          disclosureControlClass,
          'group inline-flex items-center gap-1 text-[11px] text-tertiary hover:text-main/80',
        )}
      >
        <ChevronRight
          className="h-3 w-3 transition-transform group-data-[panel-open]:rotate-90"
          strokeWidth={2}
        />
        {t('Thinking')}
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <div className="mt-1 whitespace-pre-wrap break-words border-l-2 border-line-control pl-2.5 text-[12px] italic leading-5 text-main/60">
          {text}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

// Codex-style turn fold: once a turn finishes cleanly, its work log
// (narration, tool runs, thinking) folds behind a "Worked for Xs" disclosure
// and only the final answer stays visible. Turns that ended abnormally —
// pending approval, interrupted, still running — never reach this view and
// stay fully expanded, which itself signals "this one needs attention".
export function CollapsedWorkView({
  seconds,
  children,
  label,
  messageIds = [],
  toolCallIds = [],
  steps = [],
}: {
  seconds: number | null
  label?: string
  messageIds?: string[]
  toolCallIds?: string[]
  steps?: readonly Part[]
  /** Render work only after disclosure. Historical tool output can be several
   * megabytes, so CSS-only hiding still blocks conversation open on its DOM. */
  children: () => ReactNode
}) {
  const density = useCodeHost()?.activity
  const tools = steps.filter((part): part is ToolPart => part.type === 'tool')
  const errors = tools.filter(
    (part) => part.state === 'output-error' || failedOutput(part.output),
  ).length
  let kind: 'wait' | 'run' | 'fail' | 'ok' | 'think' | undefined

  if (tools.some((part) => part.state === 'approval-requested')) kind = 'wait'
  else if (tools.some((part) => part.state !== 'output-available' && part.state !== 'output-error'))
    kind = 'run'
  else if (errors > 0) kind = 'fail'
  else if (tools.length > 0) kind = 'ok'
  else if (steps.some((part) => part.type === 'reasoning')) kind = 'think'

  const status =
    kind &&
    {
      wait: t('Needs approval'),
      run: t('Working'),
      fail: t('Error'),
      ok: t('Done'),
      think: t('Thinking'),
    }[kind]
  const [open, setOpen] = useRowDisclosure<boolean>(
    `fold:${label ?? ''}:${messageIds[0] ?? toolCallIds[0] ?? ''}`,
    false,
  )

  const quiet =
    steps.length > 0 &&
    steps.every(isRoutineActivity) &&
    !errors &&
    kind !== 'wait' &&
    kind !== 'run'

  if (quiet && (density === 'zen' || (density === 'hide-success' && kind === 'ok'))) return null

  return (
    <div
      className="tt"
      data-chat-fold=""
      data-collapsed-activity={label === 'Activity' && !open ? '' : undefined}
    >
      {!open && (
        <div hidden>
          {messageIds.map((id) => (
            <span key={id} data-chat-fold-anchor="" data-message-id={id} />
          ))}
          {toolCallIds.map((id) => (
            <span key={id} data-chat-fold-anchor="" data-tool-call-id={id} />
          ))}
        </div>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onPointerDown={(event) => {
            if (event.button !== 0) return
            setOpen((o) => !o)
          }}
          onClick={(event) => {
            if (event.detail !== 0) return
            setOpen((o) => !o)
          }}
          aria-expanded={open}
          data-chat-fold-toggle=""
          className={clsx(
            disclosureControlClass,
            'inline-flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-tertiary hover:text-main/80',
          )}
        >
          {kind && density !== 'compact' && (
            <span
              className="tt-px"
              data-kind={kind}
              role="img"
              aria-label={status}
              title={status}
            />
          )}
          {/* 'Activity' doubles as the fold's id above, so it is translated only here. */}
          {density === 'compact' && quiet && tools.length
            ? t('{n} steps', { n: String(tools.length) })
            : label === 'Activity'
              ? t('Activity')
              : (label ??
                (seconds === null
                  ? t('Worked')
                  : t('Worked for {duration}', { duration: formatWorkDuration(seconds) })))}
          {!open && errors > 0 && (
            <span className="text-tertiary">
              · {errors === 1 ? t('1 error') : t('{n} errors', { n: String(errors) })}
            </span>
          )}
          <ChevronRight
            className={clsx('h-3.5 w-3.5 transition-transform', open && 'rotate-90')}
            strokeWidth={2}
          />
        </button>
      </div>
      <div className={clsx('t-turn-fold', open && 'is-open')} inert={!open} aria-hidden={!open}>
        <div>
          <div className="space-y-2 pl-3 pt-2">{open ? children() : null}</div>
        </div>
      </div>
    </div>
  )
}

export function LoadingText({ children, className }: { children: string; className?: string }) {
  const { ref, text } = useTextSwap<HTMLSpanElement>(children)

  return (
    <span ref={ref} className={clsx('codex-shimmer-text t-text-swap', className)}>
      {text}
    </span>
  )
}

function toolElapsedSeconds(part: ToolPart, now: number): number | null {
  if (typeof part.startedAt !== 'number') return null
  // Waiting on the user's authorization isn't execution — no ticking timer
  // (and a denied call never ran, so there is nothing to time either).
  if (part.state === 'approval-requested') return null
  if (part.approval?.approved === false) return null
  if (typeof part.completedAt === 'number') {
    return Math.max(0, Math.floor((part.completedAt - part.startedAt) / 1000))
  }
  if (part.state === 'output-available' || part.state === 'output-error') {
    return null
  }
  const end = now

  return Math.max(0, Math.floor((end - part.startedAt) / 1000))
}

export function ToolElapsedBadge({ part, now }: { part: ToolPart; now: number }) {
  const isRunning =
    typeof part.startedAt === 'number' &&
    typeof part.completedAt !== 'number' &&
    part.state !== 'approval-requested' &&
    part.state !== 'output-available' &&
    part.state !== 'output-error' &&
    part.approval?.approved !== false
  const liveNow = useSecondClock(isRunning, now)
  const seconds = toolElapsedSeconds(part, now > 0 ? Math.max(now, liveNow) : liveNow)

  if (seconds === null) return null

  return (
    <span
      className="font-mono text-[11.5px] text-tertiary tabular-nums flex-shrink-0"
      style={{ transform: 'translateY(0.5px)' }}
    >
      {String(seconds)}s
    </span>
  )
}

/** `plan_update` / `plan_get` are agent bookkeeping: a shimmer line while one
 *  is in flight so the turn does not look stalled, nothing once it lands. */
export function PlanBookkeepingPart({ part, now }: { part: ToolPart; now: number }) {
  if (part.state === 'output-available' || part.state === 'output-error') return null

  return (
    <div className="text-[12.5px] text-tertiary inline-flex max-w-full items-center gap-1.5">
      <LoadingText>
        {part.toolName === 'plan_update' ? t('Updating plan progress') : t('Reading plan')}
      </LoadingText>
      <ToolElapsedBadge part={part} now={now} />
    </div>
  )
}

/** Keep the runtime beside the heading even when the reply spans several screens. */
export function AssistantReplyChrome({
  agentId,
  provider,
  title,
  streaming,
  at,
  children,
}: {
  agentId: string
  provider?: AgentProvider
  title?: string
  streaming: boolean
  at?: number
  children: ReactNode
}) {
  if (!provider && !title) return <>{children}</>

  return (
    <div className="tt flex min-w-0 items-start gap-2">
      <AgentAvatar agentId={agentId} provider={provider} face={false} size={28} />
      <div className="tt-prose min-w-0 flex-1">
        <div className="mb-2 flex items-baseline gap-2 text-[12.5px]">
          <span className="font-semibold text-main">
            {provider ? AGENT_PROVIDER[provider].label : title}
          </span>
          {streaming ? (
            <span className="inline-flex items-center gap-1.5 text-tertiary">
              <span className="tt-px" data-kind="run" aria-hidden />
              {t('Working')}
            </span>
          ) : at ? (
            <span className="text-tertiary">
              {new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </span>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  )
}
