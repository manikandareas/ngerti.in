// A Task conversation redesigned for the chat gallery: your ask as a bubble, the agent's
// reply as a page under its runtime's tile, its work folded into a pixel strip.
// Prototype only: renders the app's own message parts, sends nothing.
/* eslint-disable @typescript-eslint/no-empty-function, max-lines, no-nested-ternary, sonarjs/no-nested-conditional, sonarjs/no-nested-functions, react-refresh/only-export-components -- standalone design gallery prototype */
import { X } from 'lucide-react'
import { useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'

import { AskLine } from './AskLine'
import { BubbleRun } from './BotBubble'
import { BotComposer } from './BotComposer'
import { PixelAvatar } from './PixelAvatar'
import { PixelIcon } from './PixelIcon'
import { PX_CLOCK, PX_FILE, PX_SPARK } from './taskGlyphs'
import { TaskHalt, TaskStopped } from './TaskStatus'
import { ThreadCard, WorkLog } from './TaskWork'
import './bot-bubble.css'
import './task-turn.css'

import type { AskRequest } from './AskLine'
import type { BubbleBot, BubbleReply } from './BotBubble'
import type { WorkStep } from './TaskWork'
import type { Message } from '../../components/agent/panel/model'
import type { Part, ToolPart } from '../../components/agent/panel/parts'
import type { AgentProvider } from '../../types/runtime'

const noop = () => {}
const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const NAMES: Partial<Record<AgentProvider, string>> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
}

/** The agent as the composer sees it: no face, its runtime's name. */
export const taskAgent = (provider: AgentProvider = 'claude-code'): BubbleBot => ({
  id: 'task',
  name: NAMES[provider] ?? provider,
  background: 'none',
  provider,
})

const size = (bytes: number | null) =>
  bytes === null ? '' : bytes < 1024 ? `${String(bytes)} B` : `${(bytes / 1024).toFixed(1)} KB`

/** Your message: files as pixel cards over the bubble, the bubble as in a Bot chat. */
export function TaskAsk({ message, replyTo }: { message: Message; replyTo?: BubbleReply }) {
  const text = message.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n\n')
  const files = message.parts.flatMap((p) => (p.type === 'transfer-upload' ? p.files : []))

  return (
    <div className="tt flex flex-col items-end gap-1">
      {files.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5 pl-12">
          {files.map((file) => (
            <div
              key={file.fileName}
              className="cb-px-tile flex items-center gap-2 py-2 pr-3 pl-2.5"
            >
              <span className="text-tertiary">
                <PixelIcon rows={PX_FILE} size={3} />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-[12.5px] font-medium text-main">{file.fileName}</span>
                <span className="text-[11px] text-tertiary">{size(file.size)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      {text && (
        <div className="w-full">
          <BubbleRun
            sender={{ kind: 'me' }}
            posts={[{ id: message.id, text, at: message.createdAt ?? 0, replyTo }]}
          />
        </div>
      )}
    </div>
  )
}

/** Editing your message: the bubble itself becomes the field, with what resending does. */
export function TaskEdit({ text: initial }: { text: string }) {
  const [text, setText] = useState(initial)

  return (
    <div className="tt flex flex-col items-end gap-1.5 pl-12">
      <div className="user-message-bubble chat-bubble-mine w-full max-w-[26rem] rounded-[18px] rounded-br-md px-3 py-2">
        <textarea
          autoFocus
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Edit message"
          className="block w-full resize-none bg-transparent text-[14px] leading-[1.45] outline-none"
        />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="mr-1 text-[11.5px] text-tertiary">Resending replaces the reply below</span>
        <Button size="sm" variant="ghost" onClick={noop}>
          Cancel
        </Button>
        <Button size="sm" disabled={!text.trim() || text === initial} onClick={noop}>
          Resend
        </Button>
      </div>
    </div>
  )
}

const isWork = (p: Part): p is WorkStep =>
  p.type === 'reasoning' ||
  (p.type === 'tool' && p.toolName !== 'request_user_decision' && p.toolName !== 'create_thread')

/** Runs of thoughts and tool calls fold into one strip; everything else stands on its own. */
function blocks(parts: Part[]) {
  const out: ({ work: WorkStep[] } | { part: Part })[] = []

  for (const part of parts) {
    const last = out.at(-1)

    if (part.type === 'step-start') continue
    if (!isWork(part)) out.push({ part })
    else if (last && 'work' in last) last.work.push(part)
    else out.push({ work: [part] })
  }

  return out
}

function ReplyPart({
  part,
  agent,
  now,
  teamId,
}: {
  part: Part
  agent: string
  now: number
  teamId?: string
}) {
  if (part.type === 'text')
    return (
      <div className="tt-prose text-[14px] text-main">
        <MessageResponse teamId={teamId}>{part.text}</MessageResponse>
      </div>
    )
  if (part.type === 'turn-interrupted') {
    const usage = part.cause === 'usage_limit'

    return (
      <TaskHalt
        tone={usage ? 'usage' : part.reason === 'timeout' ? 'timeout' : 'error'}
        text={part.message}
        resetsAt={usage ? new Date(now + 90 * 60_000).toISOString() : undefined}
        onRetry={noop}
        onSwitch={part.cause ? noop : undefined}
      />
    )
  }
  if (part.type !== 'tool') return null
  const input = (part.input ?? {}) as Record<string, string | string[] | boolean | undefined>

  if (part.toolName === 'create_thread') {
    const output = (part.output ?? {}) as { agentRuntime?: AgentProvider }

    return (
      <ThreadCard
        title={String(input.title)}
        provider={output.agentRuntime ?? 'claude-code'}
        model={input.model as string | undefined}
        effort={input.effort as string | undefined}
        onOpen={noop}
      />
    )
  }

  return <AskLine request={input as unknown as AskRequest} agent={agent} />
}

/**
 * The agent's reply: no bubble, a page under its runtime's tile. Thoughts and tool calls
 * fold into strips between the text; a stopped turn ends on a pixel stop.
 */
export function TaskReply({
  message,
  now,
  provider = 'claude-code',
  teamId,
}: {
  message: Message
  now: number
  provider?: AgentProvider
  teamId?: string
}) {
  const agent = taskAgent(provider).name
  const tools = message.parts.filter((p): p is ToolPart => p.type === 'tool').length
  const live = message.parts.some(
    (p) => p.type === 'tool' && (p.state === 'input-available' || p.state === 'input-streaming'),
  )

  return (
    <div className="tt flex gap-3 pr-6">
      <span className="shrink-0 pt-0.5">
        <PixelAvatar id="task" provider={provider} size={26} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-baseline gap-2 text-[12.5px] leading-5">
          <span className="font-semibold text-main">{agent}</span>
          {live ? (
            <span className="flex items-center gap-1.5 self-center text-tertiary">
              <span className="tt-px" data-kind="run" aria-hidden />
              working
            </span>
          ) : (
            message.createdAt && <span className="text-tertiary">{time(message.createdAt)}</span>
          )}
        </div>
        {blocks(message.parts).map((block, i) =>
          'work' in block ? (
            <WorkLog key={String(i)} steps={block.work} now={now} />
          ) : (
            <ReplyPart key={String(i)} part={block.part} agent={agent} now={now} teamId={teamId} />
          ),
        )}
        {message.stoppedByUser && <TaskStopped calls={tools} />}
      </div>
    </div>
  )
}

/** One exchange: your ask, then the reply carrying `parts`. */
export function TaskExchange({
  ask,
  parts,
  now,
  stopped = false,
  teamId,
}: {
  ask: Message
  parts: Part[]
  now: number
  stopped?: boolean
  teamId?: string
}) {
  return (
    <div className="flex flex-col gap-4">
      <TaskAsk message={ask} />
      <TaskReply
        message={{ id: 'reply', role: 'assistant', createdAt: now, parts, stoppedByUser: stopped }}
        now={now}
        teamId={teamId}
      />
    </div>
  )
}

const SUGGESTIONS = [
  'Fix a failing test',
  'Review my last PR',
  'Explain this repo',
  'Write a migration',
]

/** A new chat: a pixel spark and a question over the composer, a few ways to start under it. */
export function TaskHero() {
  return (
    <div className="tt flex flex-col items-center gap-5 px-4 py-6">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="tt-title-ask">
          <PixelIcon rows={PX_SPARK} size={3} />
        </span>
        <h2 className="text-[22px] font-semibold tracking-tight text-main">
          What should we work on?
        </h2>
      </div>
      <div className="w-full max-w-[640px]">
        <BotComposer bot={taskAgent()} />
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="tt-chip rounded-full px-3 py-1 text-[12.5px] text-secondary hover:bg-state-hover hover:text-main"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Messages waiting for the turn to end, tucked under the composer's card; Steer sends one now. */
export function TaskQueue({
  items,
}: {
  items: { id: string; text: string; filePaths: string[] }[]
}) {
  const [queued, setQueued] = useState(items)

  return (
    <div className="tt">
      {queued.length > 0 && (
        <div className="tt-queue px-1.5 pt-1.5">
          <div className="flex items-center gap-1.5 px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-tertiary">
            <PixelIcon rows={PX_CLOCK} size={1.6} />
            Up next · {queued.length}
          </div>
          {queued.map((item) => (
            <div
              key={item.id}
              className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-state-hover"
            >
              <span className="min-w-0 flex-1 truncate text-main">{item.text}</span>
              {item.filePaths.map((path) => (
                <span
                  key={path}
                  className="cb-px-tile shrink-0 px-1.5 py-px font-mono text-[11px] text-secondary"
                >
                  {path}
                </span>
              ))}
              <button
                type="button"
                onClick={() => setQueued((all) => all.filter((q) => q.id !== item.id))}
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] text-secondary opacity-0 hover:bg-state-selected hover:text-main group-hover:opacity-100 focus-visible:opacity-100"
              >
                Steer now
              </button>
              <button
                type="button"
                aria-label={`Remove “${item.text}”`}
                onClick={() => setQueued((all) => all.filter((q) => q.id !== item.id))}
                className="shrink-0 rounded-md p-1 text-tertiary hover:bg-state-selected hover:text-main"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <BotComposer bot={taskAgent()} />
    </div>
  )
}
