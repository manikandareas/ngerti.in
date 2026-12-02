// A Task's work for the chat gallery: a strip of pixels, one per step, that unfolds into
// a rail of thoughts and tool calls. Prototype only: not wired into the app.
/* eslint-disable complexity -- standalone design gallery prototype */
import clsx from 'clsx'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { PixelAvatar } from './PixelAvatar'
import { PixelIcon } from './PixelIcon'
import { PX_BRANCH, PX_SHIELD } from './taskGlyphs'
import './bot-bubble.css'
import './task-turn.css'

import type { ReasoningPart, ToolPart } from '../../components/agent/panel/parts'
import type { AgentProvider } from '../../types/runtime'

export type WorkStep = ReasoningPart | ToolPart
type Kind = 'think' | 'read' | 'ok' | 'fail' | 'run'

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'LS'])

function kindOf(step: WorkStep): Kind {
  if (step.type === 'reasoning') return 'think'
  if (step.state === 'output-error') return 'fail'
  if (step.state !== 'output-available') return 'run'

  return READ_TOOLS.has(step.toolName) ? 'read' : 'ok'
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`

/** What a call did, as a verb and its object: "Ran pnpm test", "Read config.ts". */
function describe(tool: ToolPart): { verb: string; target: string } {
  const input = (tool.input ?? {}) as Record<string, unknown>
  const running = tool.state !== 'output-available' && tool.state !== 'output-error'
  const pick = (key: string) => (typeof input[key] === 'string' ? input[key] : '')

  if (tool.toolName === 'Bash')
    return { verb: running ? 'Running' : 'Ran', target: pick('command') }
  if (tool.toolName === 'Read') return { verb: 'Read', target: pick('path') || pick('file_path') }
  if (tool.toolName === 'WebFetch') return { verb: 'Fetched', target: pick('url') }

  return { verb: tool.toolName, target: JSON.stringify(input) }
}

const text = (value: unknown) =>
  typeof value === 'string' ? value : JSON.stringify(value, null, 2)

function ToolStep({
  tool,
  now,
  open: initiallyOpen,
}: {
  tool: ToolPart
  now: number
  open: boolean
}) {
  const [open, setOpen] = useState(initiallyOpen)
  const kind = kindOf(tool)
  const { verb, target } = describe(tool)
  const auto = tool.authorization?.decision === 'allow' && tool.authorization.layer === 'auto'
  const took =
    tool.startedAt &&
    (kind === 'run'
      ? `${seconds(now - tool.startedAt)}…`
      : tool.completedAt && seconds(tool.completedAt - tool.startedAt))
  const output = kind === 'run' ? tool.liveOutput?.stdout : tool.output

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="group flex w-full items-center gap-2.5 rounded-md py-1.5 pr-1 text-left text-[13px] hover:bg-state-hover"
      >
        <span className="tt-px" data-kind={kind} aria-hidden />
        <span className={clsx('shrink-0', kind === 'fail' ? 'tt-title-error' : 'text-secondary')}>
          {verb}
        </span>
        <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-main">{target}</code>
        {auto && (
          <span
            className="tt-auto flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide"
            title="Ran without asking: read-only"
          >
            <PixelIcon rows={PX_SHIELD} size={1.6} />
            auto
          </span>
        )}
        {took && <span className="shrink-0 tabular-nums text-[11.5px] text-tertiary">{took}</span>}
        <ChevronRight
          className={clsx(
            'size-3.5 shrink-0 text-tertiary transition-transform',
            open && 'rotate-90',
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div className="cb-px-tile tt-term mb-1.5 ml-[18px] px-3 py-2 text-secondary">
          {tool.toolName === 'Bash' && (
            <div className="text-main">
              <span className="tt-prompt">$ </span>
              {target}
            </div>
          )}
          {output !== undefined && output !== '' && <div>{text(output)}</div>}
          {tool.errorText && <div className="tt-term-err">{tool.errorText}</div>}
          {kind === 'run' && <span className="tt-px inline-block align-middle" data-kind="run" />}
        </div>
      )}
    </div>
  )
}

function ThinkStep({ step }: { step: ReasoningPart }) {
  return (
    <div className="flex gap-2.5 py-1.5 text-[13px]">
      <span className="tt-px mt-[5px]" data-kind="think" aria-hidden />
      <p className="min-w-0 italic leading-[1.5] text-secondary">{step.text}</p>
    </div>
  )
}

/** The steps on their rail, without the strip above them: as a tool call shows on its own. */
export function TaskSteps({
  steps,
  now,
  openAll = false,
}: {
  steps: WorkStep[]
  now: number
  openAll?: boolean
}) {
  return (
    <div className="tt tt-rail flex flex-col">
      {steps.map((step, i) =>
        step.type === 'reasoning' ? (
          <ThinkStep key={`think-${String(i)}`} step={step} />
        ) : (
          <ToolStep
            key={step.toolCallId}
            tool={step}
            now={now}
            // Failures and live output open on their own: they are what you came to see.
            open={openAll || kindOf(step) === 'fail' || kindOf(step) === 'run'}
          />
        ),
      )}
    </div>
  )
}

/**
 * A reply's work, folded: one pixel per step, in the step's color, then what it adds up
 * to. It opens into the rail; it starts open while the work runs or when a step failed.
 */
export function WorkLog({ steps, now }: { steps: WorkStep[]; now: number }) {
  const kinds = steps.map(kindOf)
  const live = kinds.includes('run')
  const [open, setOpen] = useState(live || kinds.includes('fail'))
  const tools = steps.filter((s): s is ToolPart => s.type === 'tool')
  const thoughts = steps.length - tools.length
  const starts = tools.map((t) => t.startedAt).filter((n): n is number => n !== undefined)
  const ends = tools
    .map((t) => t.completedAt ?? (live ? now : undefined))
    .filter((n): n is number => n !== undefined)
  const span = starts.length && ends.length ? Math.max(...ends) - Math.min(...starts) : 0
  const parts = [
    thoughts && `${String(thoughts)} thought${thoughts > 1 ? 's' : ''}`,
    tools.length && `${String(tools.length)} tool${tools.length > 1 ? 's' : ''}`,
  ].filter(Boolean)

  return (
    <div className="tt">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2.5 rounded-md py-1 pr-2 text-[12.5px] text-tertiary hover:text-secondary"
      >
        <span className="flex gap-[3px]" aria-hidden>
          {kinds.map((kind, i) => (
            <span key={String(i)} className="tt-px" data-kind={kind} />
          ))}
        </span>
        <span>
          {live ? 'Working' : 'Worked'}
          {span > 0 && ` ${seconds(span)}`} · {parts.join(', ')}
        </span>
        <ChevronRight
          className={clsx('size-3.5 transition-transform', open && 'rotate-90')}
          aria-hidden
        />
      </button>
      {open && (
        <div className="mt-0.5">
          <TaskSteps steps={steps} now={now} />
        </div>
      )}
    </div>
  )
}

/** A Task this one started: a pixel branch off the work into the new Task's card. */
export function ThreadCard({
  title,
  provider,
  model,
  effort,
  onOpen,
}: {
  title: string
  provider: AgentProvider
  model?: string
  effort?: string
  onOpen?: () => void
}) {
  return (
    <div className="tt flex items-start gap-2.5">
      <span className="tt-branch mt-2 shrink-0" aria-hidden>
        <PixelIcon rows={PX_BRANCH} size={2} />
      </span>
      <div className="cb-px-tile flex min-w-0 max-w-[26rem] flex-1 items-center gap-3 px-3 py-2.5">
        <PixelAvatar id="thread" provider={provider} size={32} />
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-tertiary">
            Started a Task
          </div>
          <div className="truncate text-[13.5px] font-medium text-main">{title}</div>
          <div className="text-[11.5px] capitalize text-tertiary">
            {[provider === 'codex' ? 'Codex' : 'Claude Code', model, effort]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={onOpen}>
          Open
          <ArrowUpRight className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
