import { ArrowUp, FolderGit2, GitBranch, UsersRound } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { Face, secondary } from '../redesign/shared'
import { bots, group } from '../sample'

import { OrbitFace } from './OrbitFace'

import type { projects } from './data'

export function Project({ project }: { project: (typeof projects)[number] }) {
  return (
    <div className="mx-auto w-full max-w-[764px] px-7 py-12">
      <div className="mb-4 flex items-center gap-2 text-[13px] text-secondary">
        <FolderGit2 size={17} /> Code
      </div>
      <h1 className="truncate text-[28px] font-semibold tracking-tight">{project.name}</h1>
      <p className="mt-2 text-sm text-secondary">{project.message}</p>
      <span className="mt-6 inline-flex items-center gap-1.5 rounded-lg bg-surface-sunken px-2 py-1 font-mono text-xs">
        <GitBranch size={14} />
        {project.branch}
      </span>
    </div>
  )
}

type Props = {
  conversation: { id: string; name: string; message: string }
  answer: string
  replies: string[]
  draft: string
  write: (value: string) => void
  send: (message: string) => void
  open: (id: string) => void
}

function ConversationFace({ id }: { id: string }) {
  if (id === group.id) return <UsersRound size={26} />
  const bot = bots.find((item) => item.id === id)

  return bot ? <Face bot={bot} size={36} /> : <OrbitFace id={id} size={36} />
}

export function Chat({ conversation, answer, replies, draft, write, send, open }: Props) {
  const messages = useRef<HTMLDivElement>(null)
  const { id, name, message } = conversation
  const mochi = id === 'mochi'

  useLayoutEffect(() => {
    const viewport = messages.current

    if (viewport) viewport.scrollTop = viewport.scrollHeight
  }, [replies.length])

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[764px] flex-col gap-6 px-7 py-8">
      <header className="flex items-center gap-2">
        <ConversationFace id={id} />
        <h1 className="text-lg font-semibold">{name}</h1>
      </header>
      <div ref={messages} className="min-h-0 flex-1 space-y-4 overflow-y-auto text-sm">
        <p>{mochi && answer ? 'Sampul buletin sudah dipilih.' : message}</p>
        {mochi && !answer && (
          <button type="button" className={secondary} onClick={() => open('inbox')}>
            Pilih sampul
          </button>
        )}
        {replies.map((reply, index) => (
          <p
            className="ml-auto w-fit max-w-[80%] break-words rounded-2xl bg-surface-sunken px-4 py-2.5"
            key={index}
          >
            {reply}
          </p>
        ))}
      </div>
      <form
        className="flex items-center gap-3 rounded-2xl border border-line-control p-2 pl-4 focus-within:border-line-active"
        onSubmit={(event) => {
          event.preventDefault()
          if (!draft.trim()) return
          send(draft.trim())
          write('')
        }}
      >
        <input
          className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          placeholder="Tulis pesan…"
          aria-label="Pesan"
          value={draft}
          onChange={(event) => write(event.target.value)}
        />
        <button
          type="submit"
          aria-label="Kirim"
          disabled={!draft.trim()}
          className="grid size-8 place-items-center rounded-xl bg-action-primary text-inverse disabled:opacity-40"
        >
          <ArrowUp size={16} />
        </button>
      </form>
    </div>
  )
}
