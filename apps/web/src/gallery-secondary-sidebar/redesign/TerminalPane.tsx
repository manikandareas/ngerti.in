// Redesign: the sidebar's Terminal tab, as a stack of command blocks under a composer.
// A gallery stand-in: the production terminal is the runtime's shell; these are sample outputs.
import { clsx } from 'clsx'
import { Eraser, Folder, GitBranch, Loader2, RotateCcw, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Kbd } from '../../components/ui/kbd'
import { Tooltip } from '../../components/ui/tooltip'

const COMMANDS: Record<string, string[]> = {
  help: ['Try ls, pnpm build, pnpm test or git status. ↑ brings back the last command.'],
  ls: ['README.md  package.json  public  release-report.md  src'],
  'pnpm build': [
    'vite v6.2.0 building for production…',
    '✓ 214 modules transformed.',
    '✓ built in 3.42s',
  ],
  'pnpm test': ['✓ src/layout.test.ts (12)', '✓ src/nav.test.ts (8)', 'Tests  20 passed (20)'],
  'git status': ['On branch release/4.2', 'nothing to commit, working tree clean'],
}
const SUGGESTIONS = ['ls', 'pnpm build', 'pnpm test', 'git status']
const pill =
  'flex h-6 items-center gap-1 rounded-full bg-[rgba(var(--color-text-base),0.05)] px-2 font-mono text-[11px] text-secondary [&>svg]:size-3'

type Block = { id: number; command: string; output: string[] | null; ok: boolean; ms: number }

function outcome(command: string) {
  return Object.hasOwn(COMMANDS, command)
    ? { output: COMMANDS[command], ok: true }
    : { output: [`${command}: command not found`], ok: false }
}

function status(block: Block) {
  if (!block.ok) return 'exit 127'

  return block.ms < 1000 ? `${String(block.ms)} ms` : `${(block.ms / 1000).toFixed(1)} s`
}

function CommandBlock({ block, onRerun }: { block: Block; onRerun: () => void }) {
  return (
    <div className="group rounded-2xl bg-[rgba(var(--color-text-base),0.04)] px-3 py-2.5 font-mono text-[12px] leading-5">
      <div className="flex items-center gap-2">
        <span aria-hidden className={block.ok ? 'text-success' : 'text-error'}>
          ❯
        </span>
        <span className="min-w-0 flex-1 truncate font-medium text-main">{block.command}</span>
        {block.output && (
          <Tooltip side="bottom" content="Run again">
            <button
              type="button"
              aria-label={`Run ${block.command} again`}
              onClick={onRerun}
              className="flex size-6 items-center justify-center rounded-md text-tertiary opacity-0 transition-opacity group-hover:opacity-100 hover:bg-state-hover hover:text-main focus-visible:opacity-100"
            >
              <RotateCcw className="size-3" />
            </button>
          </Tooltip>
        )}
        <span className="shrink-0 font-sans text-[11px] tabular-nums text-tertiary">
          {block.output ? status(block) : <Loader2 className="size-3 animate-spin" />}
        </span>
      </div>
      {block.output && (
        <div className="mt-1 pl-[18px]">
          {block.output.map((text, index) => (
            // Output lines repeat; their order is their identity.
            <p
              key={index}
              className={clsx(
                'break-words whitespace-pre-wrap',
                text.startsWith('✓') && 'text-success',
                !text.startsWith('✓') && (block.ok ? 'text-secondary' : 'text-error'),
              )}
            >
              {text}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export function TerminalPane() {
  const [blocks, setBlocks] = useState<Block[]>(() => [
    { id: 0, command: 'pnpm build', ...outcome('pnpm build'), ms: 3420 },
  ])
  const [input, setInput] = useState('')
  // How far back ↑ has gone through the commands run; 0 is the line being typed.
  const [back, setBack] = useState(0)
  const nextId = useRef(1)
  const log = useRef<HTMLDivElement>(null)
  const history = blocks.map((block) => block.command)

  // Scrolls only the log, not the page around it.
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [blocks])

  function run(raw: string) {
    const command = raw.trim()

    setInput('')
    setBack(0)
    if (!command) return
    if (command === 'clear') return setBlocks([])
    const id = nextId.current++
    // A made-up run time, steady for each command.
    const ms = 240 + ((command.length * 389) % 1600)

    setBlocks((all) => [...all, { id, command, output: null, ok: true, ms }])
    // A beat of work before the sample output, as a real command takes.
    window.setTimeout(
      () =>
        setBlocks((all) =>
          all.map((block) => (block.id === id ? { ...block, ...outcome(command) } : block)),
        ),
      Math.min(ms, 700),
    )
  }

  function recall(step: number) {
    const next = Math.min(Math.max(back + step, 0), history.length)

    setBack(next)
    setInput(next ? history[history.length - next] : '')
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 px-4 pt-3 pb-2">
        <span className={pill}>
          <Folder />
          ~/website
        </span>
        <span className={pill}>
          <GitBranch />
          release/4.2
        </span>
        <Tooltip side="bottom" content="Clear">
          <button
            type="button"
            aria-label="Clear"
            disabled={!blocks.length}
            onClick={() => setBlocks([])}
            className="ml-auto flex size-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main disabled:opacity-40"
          >
            <Eraser className="size-3.5" />
          </button>
        </Tooltip>
      </div>
      <div
        ref={log}
        role="log"
        aria-label="Terminal output"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3"
      >
        {blocks.length ? (
          blocks.map((block) => (
            <CommandBlock key={block.id} block={block} onRerun={() => run(block.command)} />
          ))
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center">
            <span className="ssr-icon mb-1.5 flex size-10 items-center justify-center rounded-xl text-tertiary">
              <SquareTerminal className="size-5" />
            </span>
            <p className="text-[13px] font-medium text-main">All clear</p>
            <p className="text-[12px] text-tertiary">Run a command below, or pick one.</p>
          </div>
        )}
      </div>
      <form
        className="shrink-0 px-3 pb-3"
        onSubmit={(event) => {
          event.preventDefault()
          run(input)
        }}
      >
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((command) => (
            <button
              key={command}
              type="button"
              onClick={() => run(command)}
              className="h-7 rounded-full px-2.5 font-mono text-[11.5px] text-secondary shadow-[inset_0_0_0_1px_rgb(var(--color-line-control))] transition-colors hover:bg-state-hover hover:text-main"
            >
              {command}
            </button>
          ))}
        </div>
        <label className="flex h-10 items-center gap-2 rounded-xl bg-[rgba(var(--color-text-base),0.05)] px-3 font-mono text-[12.5px] focus-within:ring-1 focus-within:ring-line-active">
          <span aria-hidden className="text-tertiary">
            ❯
          </span>
          <input
            aria-label="Command"
            placeholder="Run a command"
            value={input}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setInput(event.target.value)
              setBack(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault()
                recall(event.key === 'ArrowUp' ? 1 : -1)
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-main outline-none placeholder:font-sans placeholder:text-tertiary"
          />
          <Kbd combo="enter" />
        </label>
      </form>
    </div>
  )
}
